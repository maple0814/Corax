import { relayWorkerVersion } from "@corax/protocol";
import { steerAttempt, workerSteering, type SteeringSlot } from "./steering.js";
import { queueWorkflow } from "../context/live-workflow.js";
import { randomUUID } from "node:crypto";
import type {
  RunCommand,
  SteerCommand,
  RunFact,
  PlanStep,
  PlanRevision,
  WorkflowGraph,
} from "@corax/protocol";
import { validateDispatchInputs } from "./input-boundary.js";
import { admit, revisionExecutor } from "../domain/plan/admission.js";
import { Retryable, type Binding } from "../harness/worker.js";
import { decodeOutput } from "../harness/text.js";
import { ApprovedFiles, checksum } from "../workspace/approved-files.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session, SessionEventSink } from "./session-port.js";
import { Scheduler } from "./scheduler.js";
import { stepFailure } from "./step-failure.js";
import { mainIdentity } from "./policy.js";
type Report = (
  fact: Omit<RunFact, "runId" | "revisionId" | "hash" | "index">,
) => void;
type Attempts = Map<
  string,
  {
    attempt: number;
    stop: (retry: boolean) => boolean;
    steering?: SteeringSlot;
    signal: AbortSignal;
  }
>;
type Active = {
  startedAt: number;
  runId: string;
  attempts: Attempts;
  revisionId: string;
  hash: string;
  control: AbortController;
  done: Promise<void>;
};
export class Execution {
  private readonly active = new Map<string, Active>();
  private readonly scheduler = new Scheduler();
  constructor(
    private readonly store: PersistenceStore | undefined,
    private readonly emit: SessionEventSink,
    private readonly bindings: (
      executor?: string,
      session?: Session,
      policy?: PlanRevision["policy"],
      revision?: PlanRevision,
    ) => Binding[],
    private readonly assess?: (
      session: Session,
      plan: PlanRevision,
      graph: WorkflowGraph,
    ) => void,
  ) {}
  busy(id: string) {
    return this.active.has(id);
  }
  resource(id: string): import("@corax/protocol").RuntimeResource | undefined {
    const run = this.active.get(id);
    if (run)
      return {
        kind: "workflow",
        state: run.control.signal.aborted ? "closing" : "running",
        generation: run.runId,
        startedAt: run.startedAt,
      };
  }
  taskCount(id: string) {
    const active = this.active.get(id);
    // The run owns a slot even while waiting for its first or next step.
    return active ? Math.max(1, active.attempts.size) : 0;
  }
  async stop() {
    const all = [...this.active.values()];
    for (const x of all) x.control.abort("interrupted");
    await Promise.allSettled(all.map((x) => x.done));
  }
  steer(session: Session, cmd: SteerCommand) {
    const active = this.active.get(session.id);
    const step = active?.attempts.get(cmd.stepId);
    const current = () =>
      !!active &&
      !!step &&
      !step.signal.aborted &&
      this.active.get(session.id) === active &&
      active.attempts.get(cmd.stepId) === step &&
      step.attempt === cmd.attempt &&
      active.runId === cmd.runId &&
      active.revisionId === cmd.revisionId &&
      active.hash === cmd.hash;
    return steerAttempt(session, cmd, step?.steering, current, this.emit);
  }
  command(session: Session, command: RunCommand) {
    const { revisionId, hash, sessionId } = command;
    const current = this.active.get(sessionId);
    const denied = {
      ok: false,
      error: { code: "run_refused", message: "Run refused" },
    };
    const accepted = { ok: true, sessionId };
    if (session.id !== sessionId) return denied;
    if ("attempt" in command) {
      const currentStep = current?.attempts.get(command.stepId);
      if (
        current?.runId !== command.runId ||
        current.hash !== hash ||
        current.revisionId !== revisionId ||
        current.control.signal.aborted ||
        currentStep?.attempt !== command.attempt ||
        !currentStep.stop(command.type === "attempt.retry")
      )
        return denied;
      return accepted;
    }
    if (command.type === "run.cancel") {
      if (
        current?.revisionId !== revisionId ||
        current.hash !== hash ||
        current.control.signal.aborted
      )
        return denied;
      current.control.abort("cancelled");
      return accepted;
    }
    if (
      session.status !== "idle" ||
      session.activeTurnId ||
      current ||
      !this.store?.hasRun ||
      this.store.hasRun(sessionId, revisionId)
    )
      return denied;
    let bindings: Binding[];
    let approved: PlanRevision;
    const files = new ApprovedFiles(session.workspace);
    const check = () => {
      if (session.status !== "idle") throw new Error("stale_review");
      files.check();
      const view = this.store?.latestPlan?.(sessionId);
      if (
        !view ||
        view.revision.revisionId !== revisionId ||
        view.revision.hash !== hash
      )
        throw new Error("stale_review");
      const currentBindings = this.bindings(
        revisionExecutor(view),
        session,
        view.revision.policy,
        view.revision,
      );
      bindings ??= currentBindings;
      approved ??= view.revision;
      return admit(view, {
        sessionId,
        workspace: session.workspace,
        profiles: currentBindings.map((x) => x.profile),
        ...(view.revision.policy
          ? {
              orchestration: {
                policy: view.revision.policy,
                mainInstance: mainIdentity(session),
              },
            }
          : {}),
      });
    };
    let steps: PlanStep[];
    try {
      steps = check().steps;
    } catch {
      return denied;
    }
    const profiles = bindings!.map((b) => b.profile);
    const runId = randomUUID();
    let index = 0;
    const report: Report = (fact) =>
      this.emit("run.fact", session, {
        runId,
        revisionId,
        hash,
        index: ++index,
        ...fact,
      });
    const attempts: Attempts = new Map();
    const control = new AbortController();
    report({ state: "started", identity: files.identity });
    const done = this.scheduler
      .run(
        runId,
        steps,
        profiles,
        control,
        (step) =>
          executeStep(
            step,
            bindings.find((b) => b.profile.id === step.executorProfileId)!,
            files,
            check,
            report,
            control.signal,
            attempts,
          ),
        approved!.policy?.parallel,
      )
      .then((ok) => {
        const reason = control.signal.reason;
        const state =
          reason === "cancelled"
            ? "cancelled"
            : reason === "interrupted"
              ? "interrupted"
              : ok
                ? "completed"
                : "failed";
        // The terminal fact and its projection are persisted synchronously. Only
        // a live carrier needs a cursor; new carriers read the local window.
        const carrier =
          session.historySource === "corax" && !session.localNeedsCarrier
            ? session.localCarrier
            : undefined;
        const beforeSeq = carrier && this.store?.latestSequence(sessionId);
        report({ state });
        if (carrier && beforeSeq !== undefined) {
          session.pendingWorkflows = queueWorkflow(
            session.pendingWorkflows,
            carrier.generation,
            { runId, revisionId, hash, index, state, beforeSeq },
          );
        }
        if (
          this.assess &&
          approved.policy?.report !== "manual" &&
          this.store?.workflow
        ) {
          const graph = this.store.workflow(sessionId, runId);
          if (
            approved.policy?.report !== "changes" ||
            graph.artifacts.some((a) => a.action === "created")
          )
            this.assess(session, approved, graph);
        }
      })
      .catch(() => {
        control.abort("failed");
      })
      .finally(() => this.active.delete(sessionId));
    this.active.set(sessionId, {
      startedAt: Date.now(),
      revisionId,
      hash,
      control,
      done,
      runId,
      attempts,
    });
    return accepted;
  }
}
async function executeStep(
  step: PlanStep,
  binding: Binding,
  files: ApprovedFiles,
  check: () => void,
  report: Report,
  signal: AbortSignal,
  attempts: Attempts,
) {
  const { stepId } = step;
  const { harness, model, version } = binding.profile;
  for (let attempt = 1; ; attempt++) {
    const tag = { stepId, harness, model, attempt, identity: version };
    const timeout = AbortSignal.timeout(step.timeout * 1000);
    const local = new AbortController();
    const combined = AbortSignal.any([signal, timeout, local.signal]);
    let intent = false;
    let bound = false;
    try {
      combined.throwIfAborted();
      check();
      files.requireVacant(step.expectedArtifacts);
      const inputs = step.workspaceScope
        .filter((path) => !step.expectedArtifacts.includes(path))
        .map((path) => files.read(path));
      validateDispatchInputs(inputs);
      report({
        ...tag,
        state: "dispatch",
        inputs: inputs.map(({ path, text }) => ({
          file: path,
          bytes: Buffer.byteLength(text),
          sha256: checksum(text),
        })),
      });
      attempts.set(stepId, {
        attempt,
        signal: combined,
        stop: (retry) => {
          if (
            intent ||
            combined.aborted ||
            (retry && attempt > step.retryPolicy.maxRetries)
          )
            return false;
          report({
            ...tag,
            state: "stopping",
            detail: retry ? "retry_requested" : "stop_requested",
          });
          local.abort(retry ? "retry" : "stop");
          return true;
        },
      });
      const bind: import("../harness/worker.js").Bound = (id, send) => {
        const active = attempts.get(stepId);
        if (bound || active?.attempt !== attempt) return;
        bound = true;
        if (!combined.aborted)
          active.steering = workerSteering(step, binding, id, send, () => {
            combined.throwIfAborted();
            check();
            for (const input of inputs)
              if (files.read(input.path).text !== input.text)
                throw Error("input_changed");
          });
        report({
          ...tag,
          state: "bound",
          ...id,
          ...(active.steering ? { steer: true } : {}),
        });
      };
      const callId = harness === "api" ? randomUUID() : undefined;
      if (callId) bind({ callId });
      let apiResponse: RunFact["apiResponse"];

      check();
      const output = decodeOutput(
        await binding.adapter.execute(
          { step: structuredClone(step), files: structuredClone(inputs) },
          combined,
          bind,
          callId && binding.profile.ref
            ? (receipt) => {
                if (apiResponse) throw Error("invalid_output");
                apiResponse = { callId, receipt };
              }
            : undefined,
        ),
        step,
      );
      combined.throwIfAborted();
      if (version === relayWorkerVersion && !bound)
        throw Error("executor_unknown");
      check();
      for (const input of inputs) {
        if (files.read(input.path).text !== input.text)
          throw new Error("input_changed");
        if (harness === "checksum")
          report({
            ...tag,
            state: "verified",
            file: input.path,
            sha256: checksum(input.text),
          });
      }
      files.requireVacant(step.expectedArtifacts);
      for (const { path: file, text } of output.files) {
        combined.throwIfAborted();
        check();
        const sha256 = checksum(text);
        intent = true;
        report({ ...tag, state: "intent", file, sha256 });
        check();
        const identity = files.create(file, text);
        report({ ...tag, state: "created", file, sha256, identity });
      }
      report({
        ...tag,
        state: "succeeded",
        detail: output.summary,
        ...(apiResponse ? { apiResponse } : {}),
      });
      return;
    } catch (error) {
      const uncertain =
        error instanceof Error && error.message === "executor_unknown";
      if (
        !uncertain &&
        !intent &&
        !signal.aborted &&
        !timeout.aborted &&
        (local.signal.reason === "retry" ||
          (!combined.aborted && error instanceof Retryable)) &&
        attempt <= step.retryPolicy.maxRetries
      ) {
        report({ ...tag, state: "retry" });
        continue;
      }
      const detail = uncertain
        ? "executor_unknown"
        : timeout.aborted
          ? "timeout"
          : signal.aborted || local.signal.aborted
            ? "cancelled"
            : stepFailure(error, harness === "codex" && bound && !intent);
      report({
        ...tag,
        state:
          !uncertain && (signal.aborted || local.signal.aborted)
            ? "cancelled"
            : "failed",
        detail,
      });
      throw error;
    } finally {
      attempts.delete(stepId);
    }
  }
}
