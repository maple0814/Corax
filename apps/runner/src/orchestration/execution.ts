import { randomUUID } from "node:crypto";
import type {
  RunCommand,
  RunFact,
  PlanStep,
  PlanRevision,
  WorkflowGraph,
} from "@corax/protocol";
import { admit, revisionExecutor } from "../domain/plan/admission.js";
import { Retryable, type Binding } from "../harness/worker.js";
import { decodeOutput } from "../harness/text.js";
import { ApprovedFiles, checksum } from "../workspace/approved-files.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session, SessionEventSink } from "./session-port.js";
import { Scheduler } from "./scheduler.js";
type Report = (
  fact: Omit<RunFact, "runId" | "revisionId" | "hash" | "index">,
) => void;
type Active = {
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
    private readonly bindings: (executor?: string) => Binding[],
    private readonly assess?: (
      session: Session,
      plan: PlanRevision,
      graph: WorkflowGraph,
    ) => void,
  ) {}
  busy(id: string) {
    return this.active.has(id);
  }
  async stop() {
    const all = [...this.active.values()];
    for (const x of all) x.control.abort("interrupted");
    await Promise.allSettled(all.map((x) => x.done));
  }
  command(session: Session, command: RunCommand) {
    const { revisionId, hash, sessionId } = command;
    const current = this.active.get(sessionId);
    const denied = {
      ok: false,
      error: { code: "run_refused", message: "Run refused" },
    };
    const accepted = { ok: true, sessionId };
    if (command.type === "run.cancel") {
      if (current?.revisionId !== revisionId || current.hash !== hash)
        return denied;
      current.control.abort("cancelled");
      return accepted;
    }
    if (
      session.id !== sessionId ||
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
      files.check();
      const view = this.store?.latestPlan?.(sessionId);
      if (
        !view ||
        view.revision.revisionId !== revisionId ||
        view.revision.hash !== hash
      )
        throw new Error("stale_review");
      const currentBindings = this.bindings(revisionExecutor(view));
      bindings ??= currentBindings;
      approved ??= view.revision;
      return admit(view, {
        sessionId,
        workspace: session.workspace,
        profiles: currentBindings.map((x) => x.profile),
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
    const control = new AbortController();
    report({ state: "started", identity: files.identity });
    const done = this.scheduler
      .run(runId, steps, profiles, control, (step) =>
        executeStep(
          step,
          bindings.find((b) => b.profile.id === step.executorProfileId)!,
          files,
          check,
          report,
          control.signal,
        ),
      )
      .then((ok) => {
        const reason = control.signal.reason;
        report({
          state:
            reason === "cancelled" || reason === "interrupted"
              ? reason
              : ok
                ? "completed"
                : "failed",
        });
        if (
          this.assess &&
          this.store?.workflow &&
          reason !== "cancelled" &&
          reason !== "interrupted"
        ) {
          const graph = this.store.workflow(sessionId, runId);
          this.assess(session, approved, graph);
        }
      })
      .catch(() => {
        control.abort("failed");
      })
      .finally(() => this.active.delete(sessionId));
    this.active.set(sessionId, { revisionId, hash, control, done });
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
) {
  const { stepId } = step;
  const { harness, model, version } = binding.profile;
  for (let attempt = 1; ; attempt++) {
    const tag = { stepId, harness, model, attempt, identity: version };
    const timeout = AbortSignal.timeout(step.timeout * 1000);
    const combined = AbortSignal.any([signal, timeout]);
    let intent = false;
    try {
      combined.throwIfAborted();
      check();
      const inputs = step.workspaceScope
        .filter((path) => !step.expectedArtifacts.includes(path))
        .map((path) => files.read(path));
      if (Buffer.byteLength(JSON.stringify(inputs)) > 65536)
        throw new Error("input_limit");
      report({ ...tag, state: "dispatch" });
      const output = decodeOutput(
        await binding.adapter.execute(
          { step: structuredClone(step), files: structuredClone(inputs) },
          combined,
        ),
        step,
      );
      combined.throwIfAborted();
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
      report({ ...tag, state: "succeeded", detail: output.summary });
      return;
    } catch (error) {
      if (
        !intent &&
        !combined.aborted &&
        error instanceof Retryable &&
        attempt <= step.retryPolicy.maxRetries
      ) {
        report({ ...tag, state: "retry" });
        continue;
      }
      const detail = timeout.aborted
        ? "timeout"
        : signal.aborted
          ? "cancelled"
          : (error as NodeJS.ErrnoException)?.code === "EEXIST"
            ? "target_exists"
            : error instanceof Error &&
                [
                  "invalid_input",
                  "input_changed",
                  "invalid_output",
                  "workspace_changed",
                  "verification_failed",
                  "provider_rejected",
                  "executor_policy",
                  "executor_interrupted",
                  "executor_start",
                  "executor_empty",
                  "executor_failed",
                  "executor_tool",
                  "stale_review",
                  "input_limit",
                ].includes(error.message)
              ? error.message
              : "step_failed";
      report({
        ...tag,
        state: signal.aborted ? "cancelled" : "failed",
        detail,
      });
      throw error;
    }
  }
}
