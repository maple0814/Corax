// Child-only fault injection. No hooks, listeners or fault switches in production.
import assert from "node:assert/strict";
import fs, { readFileSync, realpathSync, writeSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import {
  defaultPolicy,
  isCoraxEvent,
  isPlanView,
  isRunFact,
  remoteRef,
  type PlanStep,
} from "@corax/protocol";
import { updateAsset, type DevInstance } from "../../src/isolation/manifest.js";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
import { LegacyApiProviders } from "./legacy-api.js";
import {
  startFixture,
  sendCommand,
  waitForMessage,
  FakeCodex,
} from "./runner-server.js";
import { crashFixtureVault } from "./crash-provider.js";

import { runMixedRetry } from "./mixed-crash.js";

const input: DevInstance = JSON.parse(readFileSync(0, "utf8"));
const root = realpathSync(input.projectRoot);
const stage = process.argv[2];
assert(stage && /^dev-fault-[a-z-]+$/.test(input.manifest.instanceId));
assert.equal(input.manifest.instanceId, `dev-fault-${stage}`);
assert.equal(input.manifest.workspace, join(root, "workspace"));
assert.equal(
  input.manifestPath,
  join(root, ".corax", "dev", input.manifest.instanceId, "manifest.json"),
);
const asset = input.manifest.assets.find(
  (x) => x.assetType === "runner_process",
);
assert(
  asset &&
    asset.status === "planned" &&
    asset.expectedIdentity?.parentPid === process.ppid,
);
const identity = {
  pid: process.pid,
  parentPid: process.ppid,
  executable: realpathSync(process.execPath),
  startedAt: new Date().toISOString(),
  cwd: process.cwd(),
  version: process.version,
};
const owned = updateAsset(input, asset.assetId, {
  status: "created",
  locator: `pid:${process.pid}`,
  expectedIdentity: identity,
});
let calls = 0;
function crash(point: string) {
  if (point !== stage) return;
  const live = JSON.parse(readFileSync(owned.manifestPath, "utf8"));
  assert.deepEqual(live, owned.manifest);
  assert.equal(identity.pid, process.pid);
  assert.equal(identity.parentPid, process.ppid);
  writeSync(1, JSON.stringify({ stage, calls, pid: process.pid }));
  process.kill(process.pid, "SIGKILL");
  throw new Error("fault_not_delivered");
}
const text = "approved payload";
if (stage === "provider-post") {
  let provider!: LegacyApiProviders;
  const request: typeof fetch = async (url, init) => {
    const endpoint = new URL(String(url));
    if (endpoint.pathname.endsWith("/models"))
      return Response.json({ data: [{ id: "planner" }, { id: "worker" }] });
    assert.equal(endpoint.pathname, "/v1/chat/completions");
    assert.equal(init?.method, "POST");
    const body = JSON.parse(String(init?.body));
    if (body.model === "planner")
      return Response.json({
        model: "planner",
        usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 },
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                summary: "create one file",
                risks: [],
                steps: [
                  {
                    stepId: "write",
                    title: "write",
                    description: "create",
                    allowedCapabilities: ["create"],
                    workspaceScope: ["result.txt"],
                    expectedArtifacts: ["result.txt"],
                    executorProfileId: "custom",
                    acceptanceCriteria: ["exact"],
                    dependsOn: [],
                    timeout: 10,
                    retryPolicy: { maxRetries: 1 },
                  },
                ],
              }),
            },
          },
        ],
      });
    assert.equal(body.model, "worker");
    calls++;
    crash("provider-post");
    throw new Error("fault_not_delivered");
  };
  const providers = (history: string) =>
    (provider = new LegacyApiProviders(
      history,
      crashFixtureVault(root),
      request,
    ));
  const f = await startFixture(
    root,
    input.manifest.workspace,
    "dev-crash",
    undefined,
    providers,
    new FakeCodex(process.platform === "win32" ? null : process.pid),
  );
  try {
    const configured = await sendCommand(f, "provider", {
      type: "provider.manage",
      action: "save",
      name: "crash-fixture",
      baseUrl: "https://crash-fixture.example/v1",
      key: "synthetic-provider-key-123456",
    });
    assert(configured.ok);
    const saved = provider.settings().providers[0];
    assert(saved);
    const main = remoteRef(saved.id, "planner");
    const executor = remoteRef(saved.id, "worker");
    assert(
      (
        await sendCommand(f, "policy", {
          type: "policy.set",
          policy: {
            ...defaultPolicy,
            mode: "manual",
            participation: "coordinate",
            report: "manual",
          },
        })
      ).ok,
    );
    const { sessionId } = await sendCommand(f, "create", {
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId);
    const planned = waitForMessage(
      f.socket,
      (message) =>
        isCoraxEvent(message.event) && message.event.type === "plan.revised",
    );
    const completed = waitForMessage(
      f.socket,
      (message) =>
        isCoraxEvent(message.event) && message.event.type === "turn.completed",
    );
    assert(
      (
        await sendCommand(f, "plan", {
          type: "turn.send",
          sessionId,
          historySource: "corax",
          text: "orchestrate a single file creation",
          main,
          executor,
        })
      ).ok,
    );
    const planEvent = await planned;
    assert(
      isCoraxEvent(planEvent.event) && planEvent.event.type === "plan.revised",
    );
    assert(isPlanView(planEvent.event.payload));
    await completed;
    const { revisionId, hash } = planEvent.event.payload.revision;
    const scope = { sessionId, revisionId, hash };
    assert(
      (
        await sendCommand(f, "review", {
          type: "plan.review",
          ...scope,
          decision: "approved",
        })
      ).ok,
    );
    assert(
      (
        await sendCommand(f, "start", {
          type: "run.start",
          ...scope,
        })
      ).ok,
    );
    throw new Error("fault_not_reached");
  } finally {
    f.socket.close();
    await f.stopRunner();
  }
}
if (stage === "partial") {
  const write = fs.writeFileSync;
  fs.writeFileSync = (file, data, options) => {
    if (typeof file === "number" && data === text) {
      writeSync(file, "approved");
      crash("partial");
    }
    return write(file, data, options);
  };
  syncBuiltinESMExports();
}
let store!: SqliteStore;
const f = await startFixture(
  root,
  input.manifest.workspace,
  "dev-crash",
  (db) => {
    store = db;
    const append = db.appendEvent.bind(db);
    db.appendEvent = (event, projection) => {
      const p = event.payload;
      if (event.type !== "run.fact" || !isRunFact(p))
        return append(event, projection);
      if (p.state === "dispatch") crash("pre-dispatch");
      if (p.state === "intent") crash("pre-intent");
      if (p.state === "created") crash("written");
      append(event, projection);
      if (p.stepId === "guard") {
        if (p.attempt === 1 && p.state === "retry") crash("retry-queued");
        if (p.attempt === 2 && p.state === "dispatch") crash("retry-dispatch");
        if (p.attempt === 2 && p.state === "bound") crash("retry-bound");
      }
      if (p.state === "dispatch") crash("committed");
      if (p.state === "intent") crash("intent");
      if (p.state === "created") crash("receipt");
      if (p.state === "stopping") crash("stopping");
    };
  },
  undefined,
  // This fixture has no separate native process. Its synthetic adapter runs
  // inside the detached fault process, whose actual group must also be gone.
  new FakeCodex(process.platform === "win32" ? null : process.pid),
  stage === "written" ? "external" : "project",
);
try {
  f.codex.models = [{ id: "mock", name: "test", isDefault: true, efforts: [] }];
  if (stage.startsWith("retry-")) await runMixedRetry(f, store, () => ++calls);
  f.codex.generateCandidate = async (_prompt, _model, signal, bound) => {
    calls++;
    crash("sent");
    bound?.({ nativeThread: "child", nativeTurn: "work" });
    if (stage === "stopping")
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    return JSON.stringify({
      summary: "ok",
      files: [{ path: "result.txt", text }],
    });
  };
  const { sessionId, threadId } = await sendCommand(f, "create", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "plan", {
    type: "turn.send",
    text: "/corax orchestrate write",
    sessionId,
  });
  assert(turnId);
  const step: PlanStep = {
    stepId: "write",
    title: "write",
    description: "create",
    allowedCapabilities: ["create"],
    workspaceScope: ["result.txt"],
    expectedArtifacts: ["result.txt"],
    executorProfileId: "codex",
    acceptanceCriteria: ["exact"],
    dependsOn: [],
    timeout: 10,
    retryPolicy: { maxRetries: 1 },
  };
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  f.codex.emitNotification("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "msg",
    delta: JSON.stringify({ summary: "create", steps: [step], risks: [] }),
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
  const scope = { sessionId, revisionId, hash };
  assert(
    (
      await sendCommand(f, "review", {
        type: "plan.review",
        ...scope,
        decision: "approved",
      })
    ).ok,
  );
  const gate = waitForMessage(
    f.socket,
    (m) =>
      isCoraxEvent(m.event) &&
      m.event.type === "run.fact" &&
      m.event.payload.state === (stage === "stopping" ? "bound" : "completed"),
  );
  assert((await sendCommand(f, "start", { type: "run.start", ...scope })).ok);
  const { event } = await gate;
  if (stage === "stopping" && isCoraxEvent(event) && isRunFact(event.payload))
    await sendCommand(f, "cancel", {
      type: "attempt.stop",
      ...scope,
      runId: event.payload.runId,
      stepId: "write",
      attempt: 1,
    });
  throw new Error("fault_not_reached");
} finally {
  f.socket.close();
  await f.stopRunner();
}
