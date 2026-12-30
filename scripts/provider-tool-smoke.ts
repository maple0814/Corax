import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  F3Native,
  firstQuestion,
  firstHistory,
  returnQuestion,
  returnHistory,
} from "./fixtures/f3-native.js";
import { existsSync, realpathSync } from "node:fs";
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
    events
      .filter((event) => event.type !== "message.delta")
      .map((event) => event.type),
    ["turn.started", "item.completed", "agent.observed", "turn.completed"],
  );
  assert.equal(events[0].payload.handoffTool, handoffTool);
  const item = events[1].payload;
  const observation = events.find(
    (event) => event.type === "agent.observed",
  )!.payload;
  assert.equal(item.method, "corax.read_handoff.v1");
  assert(isApiResponseReceipt(item.firstResponse));
  assert(isApiObservation(observation) && observation.responses.length === 2);
  assert.deepEqual(observation.responses[0], item.firstResponse);
  assert.equal(observation.responses[0].model, observation.responses[1].model);
  const parts = events.filter((event) => event.type === "message.delta");
  assert.equal(new Set(parts.map((event) => event.itemId)).size, 1);
  assert(
    parts.every(
      (event) =>
        event.itemId &&
        event.seq > events[1].seq &&
        event.seq < events.at(-1)!.seq,
    ),
  );
  assert.equal(parts.map((event) => event.payload.delta).join(""), marker);
  assert.doesNotMatch(
    JSON.stringify(events),
    /probe_call|IGNORED_PROBE_REASONING/,
  );
}

async function run() {
  const flags = process.argv.slice(2).join(" ");
  assert(["", "--live", "--f3", "--f3 --live"].includes(flags));
  const live = flags.endsWith("--live"),
    f3 = flags.startsWith("--f3");
  const native = live && f3;
  if (native) assert(process.platform === "darwin");
  const root = f3 ? join(realpathSync(homedir()), ".corax") : projectRoot();
  if (f3) assert.equal(realpathSync(root), root);
  phase = "configuration";
  const api = providerToolApi(live);
  const project = localColdProject(
    "real",
    "marker",
    undefined,
    f3 ? root : undefined,
  );
  const { workspace, plan, update } = project;
  const codex = native ? new F3Native(workspace) : new ProbeCodex();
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
      projectRoot: root,
      coraxVersion: CORAX_VERSION,
      instanceId: `dev-provider-tool-${randomUUID()}`,
    });
    providers = api.create(workspaceDatabasePath(root, workspace));
    runner = await startRunnerServer({
      workspace,
      instance,
      providers,
      codex,
      requestedPort: 0,
    });
    if (codex instanceof F3Native)
      assert(codex.identity?.version === "0.177.4" && !codex.history);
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
      if (codex instanceof ProbeCodex) {
        if (f3)
          codex.emitNotification("item/agentMessage/delta", {
            threadId: codex.nativeThread,
            turnId,
            itemId: "answer-" + turnId,
            delta: marker,
          });
        codex.emitNotification("turn/completed", {
          threadId: codex.nativeThread,
          turn: { id: turnId, status: "completed" },
        });
      }
      await wait(() => !!terminal(turnId), 95000);
      if (f3) {
        const rows = events.filter((e) => e.turnId === turnId);
        assert.equal(
          rows
            .filter((e) => e.type === "message.delta")
            .map((e) => e.payload.delta)
            .join(""),
          marker,
        );
        assert(
          !rows.some(
            (e) =>
              e.type.startsWith("approval.") ||
              e.type === "activity.updated" ||
              e.type === "run.fact",
          ),
        );
      }
      assert.equal(terminal(turnId)?.type, "turn.completed");
    };
    phase = "public_context";
    const first = await command({
      type: "turn.send",
      ...local,
      main: "codex",
      text: f3 ? firstQuestion : constraint,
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
    if (f3)
      assert(
        !offer.handoff.truncated && offer.handoff.summary === firstHistory,
      );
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
      events.find(
        (event) =>
          event.turnId === started.turnId && event.type === "item.completed",
      )?.payload.handoff,
      send.handoff,
    );
    assert.equal((await command(send)).turnId, started.turnId);
    assert.deepEqual(api.counts(), { catalogs: 1, posts: 2 });
    phase = "return_preview";
    const back = await command({
      type: "agent.handoff",
      ...local,
      target: "codex",
    });
    assert(isHandoff(back.handoff) && back.handoff.summary.includes(marker));
    assert(
      back.handoff.summary.includes(constraint) && !back.handoffToolDigest,
    );
    if (f3)
      assert(!back.handoff.truncated && back.handoff.summary === returnHistory);
    phase = "native_return";
    const next = await command({
      type: "turn.send",
      ...local,
      main: "codex",
      text: f3 ? returnQuestion : "Continue this Corax conversation.",
      handoff: back.handoff.digest,
      messageId: randomUUID(),
    });
    assert(next.turnId && next.threadId === threadId);
    assert.notEqual(codex.nativeThread, carrier);
    await completeNative(next.turnId);
    phase = "replay";
    if (f3) {
      await client.close();
      update(socket, { status: "removed" });
      socket = plan(
        "replay-client",
        "websocket_client",
        `ws://127.0.0.1:${runner.port}/ws`,
      );
      client = connect(runner);
      await client.ready();
      update(socket, { status: "created" });
    }
    const replay = await client.command({
      type: "session.replay",
      ...local,
      lastSeq: 0,
    });
    assert(replay.replayComplete);
    assert.deepEqual(replay.events, events);
    if (codex instanceof F3Native) {
      console.log("native RPC", {
        threads: codex.threadStarts,
        turns: codex.turnStarts,
        total: codex.methods.length,
      });
      codex.verify();
      assert.deepEqual(api.httpResponses(), { catalogs: 1, posts: 2 });
    }
    assert.deepEqual(api.counts(), { catalogs: 1, posts: 2 });
    assert(codex.threadStarts === 2 && codex.turnStarts === 2);
    project.check();
    console.log("verified", {
      events: events.length,
      toolItems: 1,
      receipts: 2,
      replay: "matched",
      syntheticNativeTurns: native ? 0 : codex.turnStarts,
      realNativeTurns: native ? codex.turnStarts : 0,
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
          if (codex instanceof F3Native) assert(!codex.isRunning);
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
  if (!process.argv.includes("--live")) console.error(error);
  process.exitCode = 1;
});
