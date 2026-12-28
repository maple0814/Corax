import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  defaultPolicy,
  isPlanView,
  isWorkflowGraph,
  isImplementation,
  isRunFact,
} from "@corax/protocol";
import { CORAX_VERSION, projectRoot } from "../apps/runner/src/config/index.js";
import { createDevInstance } from "../apps/runner/src/isolation/manifest.js";
import {
  ApprovedFiles,
  checksum,
} from "../apps/runner/src/workspace/approved-files.js";
import { workspaceDatabasePath } from "../apps/runner/src/persistence/session-repository.js";
import {
  startRunnerServer,
  type RunnerServer,
} from "../apps/runner/src/server/index.js";
import { FakeCodex } from "../apps/runner/test/fixtures/runner-server.js";
import { connect, type Probe } from "./fixtures/delegation-runner.js";
import { localColdProject } from "./fixtures/local-cold-project.js";
import {
  pairedApi,
  assertProposalContract,
  outputs,
  proposal,
  question,
  planner,
} from "./fixtures/paired-api.js";

type Resume = {
  project: string;
  sessionId: string;
  hash: string;
  database: string;
};
let phase = "setup";
async function run(live: boolean, resume?: Resume, pause = false) {
  const api = pairedApi(live, !!resume);
  const project = localColdProject("real", "marker", resume?.project);
  const { workspace, plan, update } = project;
  console.log(live ? "live" : "offline", project.id);
  const files = new ApprovedFiles(workspace);
  const assets = outputs.map((o) =>
    plan(o.path, "workspace_file", join(workspace, o.path), true),
  );
  const instance = createDevInstance({
    workspace,
    projectRoot: projectRoot(),
    coraxVersion: CORAX_VERSION,
    instanceId: `dev-paired-runner-${randomUUID()}`,
  });
  const codex = new FakeCodex();
  const history = workspaceDatabasePath(workspace);
  const digest = () =>
    createHash("sha256").update(readFileSync(history)).digest("hex");
  const providers = api.create(history);
  let pending: Omit<Resume, "database"> | undefined;
  let runner: RunnerServer | undefined,
    client: Probe | undefined,
    socket: string | undefined,
    failed = true;
  try {
    if (resume) {
      project.check();
      assert.equal(digest(), resume.database);
    }
    phase = "runner";
    runner = await startRunnerServer({
      workspace,
      instance,
      providers,
      codex,
      requestedPort: 0,
    });
    project.check();
    socket = plan(
      "client",
      "websocket_client",
      `ws://127.0.0.1:${runner.port}/ws`,
    );
    client = connect(runner);
    await client.ready();
    update(socket, { status: "created" });
    const { events, wait, command } = client;
    const rows = (type: string) =>
      events.filter((e) => e.type === type).map((e) => e.payload);
    const only = (type: string) => {
      const items = rows(type);
      assert.equal(items.length, 1);
      return items[0];
    };
    const policy = {
      ...defaultPolicy,
      mode: "manual",
      participation: "coordinate",
      report: "manual",
      parallel: 2,
    } as const;
    const preparation = async () => {
      if (resume) {
        phase = "resume";
        const { sessionId } = resume;
        const opening = { sessionId, historySource: "corax" } as const;
        const opened = await command({ type: "session.open", ...opening });
        assert(opened.continuation === "local" && opened.status === "idle");
        const replay = await command({
          type: "session.replay",
          ...opening,
          lastSeq: 0,
        });
        assert(replay.replayComplete && replay.events && !events.length);
        assert.deepEqual(
          replay.events.map((e) => e.type),
          [
            "session.started",
            "message.created",
            "turn.starting",
            "turn.started",
            "agent.observed",
            "plan.revised",
            "turn.completed",
          ],
        );
        assert(
          replay.events.every(
            (e) => e.sessionId === sessionId && e.threadId === opened.threadId,
          ),
        );
        assert.equal(replay.events[1].payload.text, question);
        const view = replay.events[5].payload;
        assert(
          isPlanView(view) &&
            view.revision.hash === resume.hash &&
            !view.review,
        );
        const { draft } = view.revision;
        assert.deepEqual(
          {
            ...draft,
            risks: [],
            steps: draft.steps.map((s) => ({
              ...s,
              acceptanceCriteria: ["Exact single line"],
            })),
          },
          proposal,
        );
        assert.deepEqual(providers.policy(), policy);
        const routes = api.restore(providers, history, draft);
        return { sessionId, routes, view, started: replay.events[3].payload };
      }
      phase = "catalog";
      const routes = await api.register(providers);
      await command({ type: "policy.set", policy });
      phase = "session";
      const { sessionId } = await command({
        type: "session.create",
        historySource: "corax",
      });
      assert(sessionId);
      phase = "planner";
      const send = {
        type: "turn.send",
        sessionId,
        historySource: "corax",
        messageId: randomUUID(),
        text: question,
        ...routes,
      } as const;
      const result = await command(send);
      await wait(
        () =>
          events.some((e) =>
            [
              "turn.completed",
              "turn.failed",
              "plan.invalid",
              "turn.interrupted",
            ].includes(e.type),
          ),
        96000,
      );
      if (rows("turn.failed").length) throw Error("failed");
      only("turn.completed");
      return {
        sessionId,
        routes,
        view: only("plan.revised"),
        started: only("turn.started"),
        send,
        result,
      };
    };
    const { sessionId, routes, view, started, send, result } =
      await preparation();
    phase = "proposal";

    assert(isPlanView(view) && !view.review);
    const { revision: r } = view;
    if (!resume) assertProposalContract(r.draft);
    assert.deepEqual(r.policy, policy);
    assert(
      r.parentId === null &&
        r.workspace === workspace &&
        r.sessionId === sessionId &&
        r.mainInstance === routes.main &&
        r.plannerRef === routes.main &&
        r.author === `api1 · ${planner}`,
    );
    assert.deepEqual(
      r.executors?.map((e) => [e.id, e.harness, e.ref, e.model]),
      [
        ["custom", "api", routes.executor, routes.executor.slice(44)],
        [
          "custom2",
          "api",
          routes.secondExecutor,
          routes.secondExecutor.slice(44),
        ],
      ],
    );
    assert.equal(started.main, routes.main);
    const scope = { sessionId, revisionId: r.revisionId, hash: r.hash };
    const start = { type: "run.start", ...scope } as const;
    phase = "early_dispatch";
    await command(start, resume ? "session_not_found" : "run_refused");
    if (resume)
      await command(
        {
          type: "plan.review",
          ...scope,
          hash: "0".repeat(64),
          decision: "approved",
        },
        "stale_review",
      );
    if (!live && send && result) {
      const again = await command(send);
      assert.equal(again.turnId, result.turnId);
      await command(
        { ...send, secondExecutor: routes.main },
        "request_id_conflict",
      );
    }
    project.check();
    assert(!rows("run.fact").length);
    assert.deepEqual(api.counts(), {
      catalogs: resume ? 0 : 2,
      planner: resume ? 0 : 1,
      first: 0,
      second: 0,
    });
    if (pause) {
      assert(!live && !resume);
      pending = { project: project.id, sessionId, hash: r.hash };
      return;
    }
    phase = "review";
    await command({ type: "plan.review", ...scope, decision: "approved" });
    const reviewed = only("plan.reviewed");
    assert(
      isPlanView(reviewed) &&
        reviewed.review?.decision === "approved" &&
        reviewed.review.actor === "local_user",
    );
    assert.deepEqual(reviewed.revision, r);
    assert(!rows("run.fact").length);
    project.check();
    api.approve();
    phase = "execution";
    await command(start);
    await wait(
      () =>
        rows("workflow.graph").length !== 0 ||
        rows("workflow.unavailable").length !== 0,
      100000,
    );
    const graph = only("workflow.graph");
    assert(
      isWorkflowGraph(graph) &&
        graph.hash === r.hash &&
        graph.status === "completed" &&
        graph.nodes.length === 2 &&
        graph.artifacts.length === 2,
    );
    assert.deepEqual(api.counts(), {
      catalogs: resume ? 0 : 2,
      planner: resume ? 0 : 1,
      first: 1,
      second: 1,
    });
    phase = "artifacts";
    const facts = rows("run.fact");
    assert(facts.every(isRunFact));
    assert.equal(
      new Set(facts.filter((f) => f.state === "bound").map((f) => f.callId))
        .size,
      2,
    );
    assert.deepEqual(readdirSync(workspace).sort(), [
      ".corax",
      "guard.js",
      "notify.js",
    ]);
    for (const [i, o] of outputs.entries()) {
      const step = proposal.steps[i];
      const log: import("@corax/protocol").RunFact[] = facts.filter(
        (f) => f.stepId === step.stepId,
      );
      assert.deepEqual(
        log.map((f) => f.state),
        ["dispatch", "bound", "intent", "created", "succeeded"],
      );
      assert(
        log.every((f) => f.model === r.executors?.[i].model && f.attempt === 1),
      );
      const text = files.read(o.path).text;
      assert.equal(text.trim(), o.text);
      assert(
        graph.artifacts.some(
          (a) =>
            a.file === o.path &&
            a.stepId === step.stepId &&
            a.sha256 === checksum(text) &&
            a.action === "created",
        ),
      );
    }
    phase = "diagram";
    await command({
      type: "diagram.generate",
      sessionId,
      basis: graph.runId,
      files: [],
    });
    const diagram = only("diagram.created");
    assert(
      isImplementation(diagram) &&
        diagram.files.length === 2 &&
        diagram.actions.length >= 4 &&
        !diagram.gaps.length &&
        diagram.tests === "unknown",
    );
    assert.equal(codex.turnStarts, 0);
    assert(
      !rows("workflow.assessed").length && !rows("approval.requested").length,
    );
    console.log("verified", {
      events: events.length,
      steps: graph.nodes.length,
      artifacts: diagram.files.length,
      nodes: diagram.actions.length,
      nativeTurns: codex.turnStarts,
    });
    failed = false;
  } finally {
    console.log("counts", api.counts());
    try {
      try {
        if (client) {
          await client.close();
          update(socket!, { status: "removed" });
        }
      } finally {
        if (runner) {
          await runner.close();
          console.log("runner shutdown verified");
        } else providers.close();
      }
    } finally {
      api.clear();
      for (const [i, o] of outputs.entries())
        project.retainCandidate(o.path, assets[i]);
      project.retain(failed || existsSync(instance.manifest.instanceDir));
      assert(!existsSync(instance.manifest.instanceDir));
      if (pending) await run(false, { ...pending, database: digest() });
    }
  }
}
const [action, project, sessionId, hash, database] = process.argv.slice(2);
const live = action === "--live" || action === "--resume";
const resume =
  action === "--resume" ? { project, sessionId, hash, database } : undefined;
if (resume)
  assert(
    process.argv.length === 7 &&
      /^[a-f0-9-]{36}$/.test(sessionId) &&
      [hash, database].every((s) => /^[a-f0-9]{64}$/.test(s)),
  );
else
  assert(
    process.argv.length === 2 ||
      (process.argv.length === 3 && (live || action === "--offline-restart")),
  );
run(live, resume, action === "--offline-restart").catch((error) => {
  console.error("paired probe stopped", phase);
  if (!live) console.error(error);
  process.exitCode = 1;
});
