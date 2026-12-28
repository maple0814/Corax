import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  handoffTool,
  isApiObservation,
  isApiResponseReceipt,
  isHandoff,
  type CoraxEvent,
} from "@corax/protocol";
import { CORAX_VERSION, projectRoot } from "../apps/runner/src/config/index.js";
import { createDevInstance } from "../apps/runner/src/isolation/manifest.js";
import { cleanupDevInstance } from "../apps/runner/src/isolation/cleanup.js";
import { workspaceDatabasePath } from "../apps/runner/src/persistence/session-repository.js";
import {
  startRunnerServer,
  type RunnerServer,
} from "../apps/runner/src/server/index.js";
import { FakeCodex } from "../apps/runner/test/fixtures/runner-server.js";
import { connect, type Probe } from "./fixtures/delegation-runner.js";
import { localColdProject } from "./fixtures/local-cold-project.js";
import {
  constraint,
  marker,
  providerToolApi,
  question,
} from "./fixtures/provider-tool-api.js";

let phase = "arguments";
class ProbeCodex extends FakeCodex {
  nativeThread: string | undefined;
  override startTurn(...args: Parameters<FakeCodex["startTurn"]>) {
    this.nativeThread = args[0];
    return super.startTurn(...args);
  }
}
function verifyToolEvents(events: CoraxEvent[]) {
  assert.deepEqual(
    events.map((event) => event.type),
    [
      "turn.started",
      "item.completed",
      "agent.observed",
      "message.delta",
      "turn.completed",
    ],
  );
  assert.equal(events[0].payload.handoffTool, handoffTool);
  const item = events[1].payload;
  const observation = events[2].payload;
  assert.equal(item.method, "corax.read_handoff.v1");
  assert(isApiResponseReceipt(item.firstResponse));
  assert(isApiObservation(observation) && observation.responses.length === 2);
  assert.deepEqual(observation.responses[0], item.firstResponse);
  assert.equal(observation.responses[0].model, observation.responses[1].model);
  assert.equal(events[3].payload.delta, marker);
  assert.doesNotMatch(
    JSON.stringify(events),
    /probe_call|IGNORED_PROBE_REASONING/,
  );
}

async function run() {
  assert(
    process.argv.length === 2 ||
      (process.argv.length === 3 && process.argv[2] === "--live"),
  );
  const live = process.argv[2] === "--live";
  phase = "configuration";
  const api = providerToolApi(live);
  const project = localColdProject("real", "marker");
  const { workspace, plan, update } = project;
  const codex = new ProbeCodex();
  let instance: ReturnType<typeof createDevInstance> | undefined,
    providers: ReturnType<typeof api.create> | undefined,
    runner: RunnerServer | undefined,
    client: Probe | undefined,
    socket: string | undefined,
    toolTerminal = "not_observed",
    failed = true;
  console.log(live ? "live" : "synthetic", project.id);
  try {
    phase = "runner";
    instance = createDevInstance({
      workspace,
      projectRoot: projectRoot(),
      coraxVersion: CORAX_VERSION,
      instanceId: `dev-provider-tool-${randomUUID()}`,
    });
    providers = api.create(workspaceDatabasePath(workspace));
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
    phase = "catalog";
    const target = await api.register(client);
    const { command, events, wait } = client;
    const created = await command({
      type: "session.create",
      historySource: "corax",
    });
    assert(created.sessionId && created.threadId);
    const { sessionId, threadId } = created;
    const local = { sessionId, historySource: "corax" } as const;
    const preview = () => command({ type: "agent.handoff", ...local, target });
    assert.equal((await preview()).handoffToolDigest, undefined);
    const terminal = (turnId: string) =>
      events.find(
        (event) =>
          event.turnId === turnId &&
          ["turn.completed", "turn.failed", "turn.interrupted"].includes(
            event.type,
          ),
      );
    const completeNative = async (turnId: string) => {
      assert(codex.nativeThread);
      codex.emitNotification("turn/completed", {
        threadId: codex.nativeThread,
        turn: { id: turnId, status: "completed" },
      });
      await wait(() => !!terminal(turnId));
      assert.equal(terminal(turnId)?.type, "turn.completed");
    };
    phase = "public_context";
    const first = await command({
      type: "turn.send",
      ...local,
      main: "codex",
      text: constraint,
      messageId: randomUUID(),
    });
    assert(first.turnId);
    const carrier = codex.nativeThread;
    assert(carrier && carrier !== threadId);
    await completeNative(first.turnId);
    const offer = await preview();
    assert(isHandoff(offer.handoff) && offer.handoffToolDigest);
    const send = {
      type: "turn.send",
      ...local,
      main: target,
      text: question,
      handoff: offer.handoffToolDigest,
      handoffTool,
      messageId: randomUUID(),
    } as const;
    phase = "local_rejection";
    await command(
      { ...send, handoff: offer.handoff.digest },
      "binding_changed",
    );
    await command({ ...send, handoffTool: undefined }, "binding_changed");
    assert.deepEqual(api.counts(), { catalogs: 1, posts: 0 });
    api.confirm(offer.handoff.summary);
    phase = "tool_terminal";
    const started = await command(send);
    assert(started.turnId);
    await wait(() => !!terminal(started.turnId!), 95000);
    const end = terminal(started.turnId)!;
    toolTerminal = end.type;
    if (end.type !== "turn.completed") {
      const allowed = [
        "provider_response",
        "provider_auth",
        "provider_rejected",
        "binding_changed",
      ];
      console.log(
        "terminal",
        end.type,
        allowed.includes(String(end.payload.code)) ? end.payload.code : "other",
      );
    }
    assert.equal(end.type, "turn.completed");
    verifyToolEvents(events.filter((event) => event.turnId === started.turnId));
    assert.equal(
      events.find((event) => event.type === "item.completed")?.payload.handoff,
      send.handoff,
    );
    assert.equal((await command(send)).turnId, started.turnId);
    assert.deepEqual(api.counts(), { catalogs: 1, posts: 2 });
    phase = "synthetic_return";
    const back = await command({
      type: "agent.handoff",
      ...local,
      target: "codex",
    });
    assert(isHandoff(back.handoff) && back.handoff.summary.includes(marker));
    assert(
      back.handoff.summary.includes(constraint) && !back.handoffToolDigest,
    );
    const next = await command({
      type: "turn.send",
      ...local,
      main: "codex",
      text: "Continue this Corax conversation.",
      handoff: back.handoff.digest,
      messageId: randomUUID(),
    });
    assert(next.turnId && next.threadId === threadId);
    assert.notEqual(codex.nativeThread, carrier);
    await completeNative(next.turnId);
    phase = "replay";
    const replay = await command({
      type: "session.replay",
      ...local,
      lastSeq: 0,
    });
    assert(replay.replayComplete);
    assert.deepEqual(replay.events, events);
    assert(codex.threadStarts === 2 && codex.turnStarts === 2);
    project.check();
    console.log("verified", {
      events: events.length,
      toolItems: 1,
      receipts: 2,
      replay: "matched",
      syntheticNativeTurns: codex.turnStarts,
      realNativeTurns: 0,
      workspaceFiles: 0,
    });
    failed = false;
  } finally {
    console.log("attempts", api.counts());
    console.log("http responses", api.httpResponses());
    console.log("tool terminal", toolTerminal);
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
        } else {
          providers?.close();
          if (instance && existsSync(instance.manifest.instanceDir))
            assert(cleanupDevInstance(instance).removed);
        }
      }
    } finally {
      api.clear();
      const runnerInstanceRemoved =
        !instance || !existsSync(instance.manifest.instanceDir);
      let historyVerified = false;
      try {
        project.retain(failed || !runnerInstanceRemoved);
        historyVerified = true;
        assert(runnerInstanceRemoved);
        console.log("workspace history retained", project.id);
      } finally {
        console.log("cleanup", { runnerInstanceRemoved, historyVerified });
      }
    }
  }
}
run().catch((error) => {
  console.error("provider tool probe stopped", phase);
  if (process.argv.length === 2) console.error(error);
  process.exitCode = 1;
});
