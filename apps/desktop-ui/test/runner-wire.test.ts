import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { CORAX_VERSION, type CoraxCommand } from "@corax/protocol";
import { CoraxRunnerClient } from "../src/runner/client.js";

const ready = { kind: "ready", version: CORAX_VERSION, protocolVersion: 1 };
const group = { sessionId: "group", threadId: "thread" };
const profile = {
  version: 1,
  runtime: "codex",
  runtimeVersion: "0.177.4",
  instanceId: "a",
  capabilities: ["readOnly", "history", "resume"],
};
const exit = {
  kind: "event",
  event: {
    version: 1,
    type: "runner.exited",
    eventId: "event",
    seq: 1,
    sessionId: "global",
    occurredAt: new Date().toISOString(),
    payload: {},
  },
};

function setup(t: TestContext) {
  const sockets: Wire[] = [];
  const timers = new Set<number>();
  let next = 0;
  const states: [string, string | undefined][] = [];
  const events: string[] = [];
  let hello: unknown = ready;
  let instanceId = "runner";
  let workspace = "/workspace";
  let scope: string | undefined;
  class Wire {
    static OPEN = 1;
    readyState = 1;
    protocol = "corax.v1";
    sent: { requestId: string; command: CoraxCommand }[] = [];
    onmessage?: (e: { data: unknown }) => void;
    onclose?: () => void;
    constructor() {
      sockets.push(this);
      queueMicrotask(() => this.receive(hello));
    }
    send(data: string) {
      this.sent.push(JSON.parse(data));
    }
    receive(value: unknown) {
      this.onmessage?.({ data: JSON.stringify(value) });
    }
    reply(fields: object, index = this.sent.length - 1) {
      this.receive({
        kind: "result",
        version: 1,
        ok: true,
        requestId: this.sent[index].requestId,
        ...fields,
      });
    }
    close() {
      this.readyState = 3;
    }
  }
  const client = new CoraxRunnerClient();
  client.onState((state, code) => states.push([state, code]));
  client.onEvent((event) => events.push(event.type));
  t.after(() => client.disconnect());
  for (const [key, value] of Object.entries({
    window: {
      setTimeout: () => {
        timers.add(++next);
        return next;
      },
      clearTimeout: (id: number) => timers.delete(id),
    },
    WebSocket: Wire,
    fetch: async () =>
      Response.json({
        ...ready,
        workspace,
        scope,
        retained: 1,
        instanceId,
        codexVersion: "0.177.4",
        secretBearing: true,
        token: "0".repeat(48),
        port: 4310,
      }),
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return {
    client,
    sockets,
    bootstrap: (id: string, path = "/workspace", nextScope?: string) => {
      scope = nextScope;
      instanceId = id;
      workspace = path;
    },
    states,
    events,
    timers,
    connect: async (frame: unknown = ready) => {
      hello = frame;
      await client.connect();
      return sockets.at(-1)!;
    },
  };
}

test("invalid capability receipt invalidates both in-flight commands before a late success; reconnect cannot inherit a stream", async (t) => {
  const { client, states, events, timers, connect } = setup(t);
  const wire = await connect();
  const connected = client.connectionGuard();
  const delivered = Promise.allSettled([
    client.command({ type: "agent.profile" }),
    client.command({
      type: "turn.send",
      sessionId: group.sessionId,
      text: "once",
    }),
  ]);
  assert.equal(timers.size, 2);
  wire.reply({ profile: { ...profile, capabilities: ["workspaceWrite"] } }, 0);
  wire.reply({ profile }, 0);
  wire.reply({ ...group, turnId: "late" }, 1);
  wire.receive(exit);
  assert.equal(connected(), false);
  assert.equal(wire.readyState, 3);
  assert.equal(client.retained, 0);
  assert.equal(timers.size, 0);
  assert.equal(client.workspace, undefined);
  assert.deepEqual(states.at(-1), ["error", "unsupported_protocol_version"]);
  for (const result of await delivered) {
    assert(result.status === "rejected");
    assert.match(result.reason.message, /Runner disconnected/);
  }
  await assert.rejects(
    client.command({ type: "session.list" }),
    /not connected/,
  );
  const again = await connect();
  assert.notEqual(again, wire);
  assert.equal(again.sent.length, 0);
  wire.receive(exit);
  wire.onclose?.();
  assert.deepEqual(events, []);
  assert(client.connectionGuard()() && client.instanceId === "runner");
  assert.equal(wire.sent.length, 2);
  assert.equal(connected(), false);
});

test("bad handshake, corrupt event or result and unsupported wire data never become desktop state", async (t) => {
  const { client, states, events, timers, connect } = setup(t);
  await assert.rejects(
    connect({ ...ready, protocolVersion: 2 }),
    /unsupported_protocol_version/,
  );
  for (const data of [
    null,
    "{",
    new Uint8Array(),
    JSON.stringify(ready),
    JSON.stringify({ ...exit, version: 2 }),
    JSON.stringify({ ...exit, event: { ...exit.event, version: 2 } }),
    JSON.stringify({ kind: "error", version: 1 }),
    ...[
      { version: 2 },
      { ok: "true" },
      { profile: { ...profile, version: 2 } },
      { profile: { ...profile, instanceId: "a".repeat(129) } },
      { profile: { ...profile, capabilities: ["resume"] } },
      { profile: { ...profile, permissions: "write" } },
    ].map((patch) =>
      JSON.stringify({
        kind: "result",
        version: 1,
        ok: true,
        requestId: "probe",
        ...patch,
      }),
    ),
  ]) {
    const wire = await connect();
    wire.onmessage?.({ data });
    assert.equal(client.instanceId, undefined);
    assert.equal(wire.readyState, 3);
    assert.deepEqual(states.at(-1), ["error", "unsupported_protocol_version"]);
    assert.equal(timers.size, 0);
  }
  assert.deepEqual(events, []);
});

test("a valid envelope for the wrong operation or group cannot establish a binding or start replay", async (t) => {
  const { client, connect, timers } = setup(t);
  const opened = {
    ...group,
    nativePersistence: "persistent",
    continuation: "resume",
    readOnly: false,
    status: "idle",
  };
  const created = { ...group, nativePersistence: "persistent" };
  const status = { ...group, status: "idle", nativeSelection: { id: "model" } };
  for (const [type, reply] of [
    ["session.create", opened],
    ["session.create", status],
    ["session.create", { ...group, turnId: "previous" }],
    ["session.open", created],
    ["session.open", { ...opened, sessionId: "another" }],
    ["session.open", { ...group, readOnly: false, status: 7 }],
    ["session.status", opened],
    ["session.status", { ...status, sessionId: "another" }],
    ["session.status", { ...status, status: "unknown" }],
    ["agent.profile", created],
    ["session.list", { profile }],
    ["session.list", { sessions: [], nativeHistory: [] }],
  ] as const) {
    const wire = await connect();
    const result = client.command(
      type === "session.open" || type === "session.status"
        ? { type, sessionId: group.sessionId }
        : { type },
    );
    const rejected = assert.rejects(result, /Runner disconnected/);
    wire.reply(reply);
    assert.equal(wire.readyState, 3, type);
    await rejected;
    assert.equal(wire.sent.length, 1);
    assert.equal(timers.size, 0);
  }
});

test("local close binds the selected stream before send and requires the matching receipt", async (t) => {
  const { client, connect, timers } = setup(t);
  const command = {
    type: "session.close",
    ...group,
    historySource: "corax",
  } as const;
  const legacy = { type: "session.close", sessionId: group.sessionId } as const;
  const denied = { ok: false, error: { code: "turn_active", message: "busy" } };
  async function selected() {
    const wire = await connect();
    await assert.rejects(client.command(command), /session_scope_mismatch/);
    const loaded = client.restoreSession(group.sessionId, group.threadId);
    wire.reply({
      sessionId: group.sessionId,
      events: [],
      nextSeq: 0,
      replayComplete: true,
    });
    await loaded;
    await assert.rejects(
      client.command({ ...command, threadId: "other" }),
      /session_scope_mismatch/,
    );
    assert.equal(wire.sent.length, 1);
    return wire;
  }
  for (const fields of [
    {},
    { sessionId: group.sessionId },
    { threadId: group.threadId },
    { ...group, sessionId: "other" },
    { ...group, threadId: "other" },
    { ...group, turnId: "unexpected" },
    { ...group, readOnly: false },
    { ...denied, sessionId: "other" },
    { ...denied, threadId: "other" },
  ]) {
    const wire = await selected();
    const result = client.command(command);
    wire.reply(fields);
    wire.reply(group);
    await assert.rejects(result, /Runner disconnected/);
    assert.equal(wire.readyState, 3);
    assert.equal(timers.size, 0);
  }
  const wire = await selected();
  const refused = client.command(command);
  wire.reply(denied);
  assert.equal((await refused).error?.code, "turn_active");
  const dismissed = client.command(command);
  wire.reply(group);
  assert((await dismissed).ok);
  const old = client.command(legacy);
  wire.reply({ sessionId: group.sessionId });
  assert((await old).ok);
  const wrong = client.command(legacy);
  wire.reply({ sessionId: "other" });
  await assert.rejects(wrong, /Runner disconnected/);
  assert.equal(timers.size, 0);
});

test("a broken replay disposes queued live frames and ignores the old reply even when the same group reopens", async (t) => {
  const { client, connect, events, timers, states } = setup(t);
  const old = await connect();
  const first = assert.rejects(
    client.restoreSession(group.sessionId, group.threadId),
    /Runner disconnected/,
  );
  const frame = { ...exit.event, ...group, type: "session.started" };
  const page = {
    sessionId: group.sessionId,
    events: [frame],
    nextSeq: 1,
    replayComplete: true,
  };
  old.receive({ kind: "event", event: frame });
  old.reply({ ...page, nextSeq: 2 });
  await first;
  assert.equal(timers.size, 0);
  const current = await connect();
  const restored = client.restoreSession(group.sessionId, group.threadId);
  old.reply({ ...page, requestId: current.sent[0].requestId });
  old.onclose?.();
  assert.deepEqual(events, []);
  assert.equal(timers.size, 1);
  current.reply(page);
  await restored;
  assert.deepEqual(events, ["session.started"]);
  assert.deepEqual(
    states.map(([s]) => s),
    ["connecting", "ready", "error", "connecting", "ready"],
  );
  assert.equal(timers.size, 0);
});

test("an incomplete initial replay closes the connection and reports unavailable history", async (t) => {
  const { client, connect, events, states, timers } = setup(t);
  const wire = await connect();
  const restored = client.restoreSession(group.sessionId, group.threadId);
  wire.reply({
    sessionId: group.sessionId,
    events: [],
    nextSeq: 0,
    replayComplete: false,
  });

  await assert.rejects(restored, /event_replay_incomplete/);
  assert.equal(wire.readyState, 3);
  assert.equal(client.connectionGuard()(), false);
  assert.equal(timers.size, 0);
  assert.deepEqual(states.at(-1), ["error", "event_replay_incomplete"]);
  assert.deepEqual(events, []);

  wire.receive({
    kind: "event",
    version: 1,
    event: { ...exit.event, ...group, type: "session.started" },
  });
  assert.deepEqual(events, []);
});

test("an incomplete replay can reconnect the same group without admitting old socket events", async (t) => {
  const { client, connect, events, states, timers } = setup(t);
  const firstWire = await connect();
  const firstReplay = client.restoreSession(group.sessionId, group.threadId);
  firstWire.reply({
    sessionId: group.sessionId,
    events: [],
    nextSeq: 0,
    replayComplete: false,
  });

  await assert.rejects(firstReplay, /event_replay_incomplete/);
  assert.equal(firstWire.readyState, 3);
  assert.equal(client.connectionGuard()(), false);
  assert.equal(timers.size, 0);

  const secondWire = await connect();
  assert.notEqual(secondWire, firstWire);
  const restored = client.restoreSession(group.sessionId, group.threadId);
  const frame = {
    ...exit.event,
    ...group,
    type: "session.started",
    eventId: "reconnected",
    seq: 1,
  };

  firstWire.receive({ kind: "event", version: 1, event: frame });
  assert.deepEqual(events, []);
  secondWire.reply({
    sessionId: group.sessionId,
    events: [frame],
    nextSeq: 1,
    replayComplete: true,
  });

  await restored;
  assert.deepEqual(events, ["session.started"]);
  assert(client.connectionGuard()());
  assert.deepEqual(
    states.map(([state]) => state),
    ["connecting", "ready", "error", "connecting", "ready"],
  );
  assert.equal(timers.size, 0);
});

test("a live gap pauses observation without disconnecting and an abandoned page cannot mark a new selection current", async (t) => {
  const { client, connect, events, states } = setup(t);
  const wire = await connect();
  const changes: boolean[] = [];
  const stop = client.onReplayChange((value) => changes.push(value));
  const first = client.restoreSession(group.sessionId, group.threadId);
  const page = {
    sessionId: group.sessionId,
    nextSeq: 0,
    events: [],
    replayComplete: true,
  };
  wire.reply(page);
  await first;
  changes.length = 0;
  const frame = (seq: number) => ({
    ...exit.event,
    ...group,
    type: "session.status",
    payload: { status: "running" },
    eventId: `e${seq}`,
    seq,
    previousSessionSeq: seq - 1,
  });
  wire.receive({ kind: "event", version: 1, event: frame(2) });
  assert.deepEqual(changes, [true]);
  assert.equal(wire.sent[1].command.type, "session.replay");
  assert(client.connectionGuard()());
  const second = client.restoreSession("next", "other");
  const before = changes.length;
  assert.equal(changes.at(-1), true);
  wire.reply({ ...page, nextSeq: 2, events: [frame(1), frame(2)] }, 1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(changes.length, before);
  assert.deepEqual(events, []);
  wire.reply({ ...page, sessionId: "next" }, 2);
  await second;
  assert.equal(changes.at(-1), false);
  assert.deepEqual(
    states.map(([s]) => s),
    ["connecting", "ready"],
  );
  stop();
  const count = changes.length;
  const third = client.restoreSession(group.sessionId, group.threadId);
  wire.reply(page);
  await third;
  assert.equal(changes.length, count);
});

test("legacy open, additive metadata, normal refusal and a late duplicate keep the same connection usable", async (t) => {
  const { client, connect, events, timers, states } = setup(t);
  const wire = await connect({ ...ready, note: "future" });
  const valid = client.connectionGuard();
  const capability = client.command({ type: "agent.profile" });
  wire.reply({ profile, annotation: true });
  assert.deepEqual((await capability).profile, profile);
  wire.reply({ profile });
  const refused = client.command({
    type: "turn.send",
    sessionId: group.sessionId,
    text: "/review",
  });
  wire.reply({
    ok: false,
    error: { code: "capability_unavailable", message: "unsupported" },
  });
  assert.equal((await refused).error?.code, "capability_unavailable");
  const open = client.command({
    type: "session.open",
    sessionId: group.sessionId,
  });
  wire.reply({ ...group, readOnly: true, status: "idle", note: 1 });
  assert.equal((await open).nativePersistence, undefined);
  const restore = client.restoreSession(group.sessionId, group.threadId);
  wire.reply({
    sessionId: group.sessionId,
    events: [],
    nextSeq: 0,
    replayComplete: true,
  });
  await restore;
  wire.receive({ ...exit, annotation: true });
  wire.receive({
    kind: "event",
    version: 1,
    event: { ...exit.event, ...group, type: "session.started" },
  });
  assert.deepEqual(events, ["runner.exited", "session.started"]);
  assert.equal(timers.size, 0);
  assert.deepEqual(
    states.map(([state]) => state),
    ["connecting", "ready"],
  );
  assert(valid());
});

test("history receipts bind imports and rebuilds to their original group and logical thread", async (t) => {
  const { client, connect, timers } = setup(t);
  const sessionId = group.sessionId;
  const preview = { nativeId: "native", title: "Record", updatedAt: 1 };
  const sync = {
    type: "history.import",
    instanceId: "a",
    sessionId,
    nativeId: preview.nativeId,
    preview,
  } as const;
  const rebuild = {
    type: "history.rebuild",
    sessionId,
    digest: "a".repeat(64),
  } as const;
  const refusal = {
    ok: false,
    error: { code: "rebuild_rejected", message: "denied" },
  };
  const cases: [CoraxCommand, object][] = [
    [sync, { sessionId: "other" }],
    [sync, {}],
    [sync, group],
    [{ type: "history.import", nativeId: "native" }, {}],
    [
      { type: "history.preview", sessionId },
      { ...group, rebuild: { digest: rebuild.digest, summary: "preview" } },
    ],
    [rebuild, { sessionId }],
    [rebuild, { ...group, sessionId: "other" }],
    [rebuild, { sessionId, threadId: "new-native-id" }],
    [rebuild, { ...group, turnId: "unrelated" }],
    [rebuild, { ...refusal, sessionId: "other" }],
    [rebuild, { ...refusal, sessionId, threadId: "other" }],
  ];
  for (const [cmd, fields] of cases) {
    const wire = await connect();
    const loaded = client.restoreSession(sessionId, group.threadId);
    wire.reply({ sessionId, events: [], nextSeq: 0, replayComplete: true });
    await loaded;
    const result = client.command(cmd);
    client.clearSelection();
    wire.reply(fields);
    const [outcome] = await Promise.allSettled([result]);
    assert.equal(outcome.status, "rejected", JSON.stringify(fields));
    assert.equal(wire.readyState, 3);
    assert.equal(wire.sent.length, 2);
    assert.equal(timers.size, 0);
  }
});

test("project import may select another group, while scoped import and rebuild keep the existing stream", async (t) => {
  const { client, connect, timers } = setup(t);
  const wire = await connect();
  const sessionId = group.sessionId;
  const loaded = client.restoreSession(sessionId, group.threadId);
  wire.reply({ sessionId, events: [], nextSeq: 0, replayComplete: true });
  await loaded;
  const preview = { nativeId: "native", title: "Record", updatedAt: 1 };
  const project = {
    type: "history.import",
    instanceId: "a",
    nativeId: preview.nativeId,
    preview,
  } as const;
  const rebuild = {
    type: "history.rebuild",
    sessionId,
    digest: "a".repeat(64),
  } as const;
  const operations: [CoraxCommand, object][] = [
    [project, { sessionId: "imported" }],
    [{ ...project, sessionId }, { sessionId }],
    [
      rebuild,
      { ok: false, error: { code: "rebuild_rejected", message: "denied" } },
    ],
    [rebuild, { ...group, annotation: "accepted" }],
  ];
  for (const [cmd, fields] of operations) {
    const result = client.command(cmd);
    wire.reply(fields);
    assert.deepEqual(await result, {
      version: 1,
      kind: "result",
      requestId: wire.sent.at(-1)!.requestId,
      ok: true,
      ...fields,
    });
  }
  assert(client.connectionGuard()());
  assert.equal(timers.size, 0);
});

test("provider settings are not conversation receipts and cannot be accepted for unrelated requests", async (t) => {
  const { client, connect } = setup(t);
  const providers = {
    providers: [],
    pending: false,
    plan: "",
    exec: "",
    main: "codex",
  };
  const list = { type: "provider.manage", action: "list" } as const;
  for (const [cmd, result] of [
    [list, { providers, ...group }],
    [list, {}],
    [{ type: "workspace.status" }, { providers }],
  ] as const) {
    const wire = await connect();
    const request = client.command(cmd);
    wire.reply(result);
    await assert.rejects(request, /Runner disconnected/);
    assert.equal(wire.readyState, 3);
  }
  const wire = await connect();
  const ok = client.command(list);
  wire.reply({ providers });
  assert.deepEqual((await ok).providers, providers);
});

test("send replies belong to the submitted group and logical thread, even after deselection", async (t) => {
  const { client, connect, timers, states } = setup(t);
  const command = {
    type: "turn.send",
    sessionId: group.sessionId,
    text: "continue",
    messageId: "message",
  } as const;
  const accepted = { ...group, turnId: "turn" };
  const denied = { ok: false, error: { code: "native_busy", message: "busy" } };
  async function selected() {
    const wire = await connect();
    const loaded = client.restoreSession(group.sessionId, group.threadId);
    wire.reply({
      sessionId: group.sessionId,
      events: [],
      nextSeq: 0,
      replayComplete: true,
    });
    await loaded;
    return wire;
  }
  for (const fields of [
    { ...accepted, sessionId: "another" },
    { ...accepted, threadId: "native-instead-of-logical" },
    { threadId: group.threadId, turnId: "turn" },
    { sessionId: group.sessionId, turnId: "turn" },
    group,
    { ...denied, sessionId: "another" },
    { ...denied, readOnly: true },
  ]) {
    const wire = await selected();
    const sent = client.command(command);
    client.clearSelection();
    wire.reply(fields);
    wire.reply(accepted);
    await assert.rejects(sent, /Runner disconnected/);
    assert.deepEqual(states.at(-1), ["error", "unsupported_protocol_version"]);
    assert.equal(wire.readyState, 3);
    assert.equal(
      wire.sent.filter((r) => r.command.type === "turn.send").length,
      1,
    );
    assert.equal(timers.size, 0);
  }
  const wire = await selected();
  for (const fields of [
    denied,
    { ...denied, sessionId: group.sessionId },
    accepted,
  ]) {
    const sent = client.command(command);
    wire.reply(fields);
    assert.equal((await sent).ok, fields === accepted);
  }
  const sent = client.command(command);
  client.clearSelection();
  wire.reply(accepted);
  assert.equal((await sent).turnId, "turn");
  assert(client.connectionGuard()());
  assert.equal(timers.size, 0);
});

test("explicit reconnect only consumes the shell-confirmed instance for the same project", async (t) => {
  const { client, connect, bootstrap, sockets, states } = setup(t);
  const calls: string[] = [];
  let answer: unknown = "dev-second";
  Object.assign(window, {
    __TAURI_INTERNALS__: {
      invoke: async (command: string, args: { instanceId: string }) => {
        assert.equal(command, "reconnect_runner");
        assert.deepEqual(Object.keys(args), ["instanceId"]);
        calls.push(args.instanceId);
        return answer;
      },
    },
  });
  bootstrap("dev-first");
  const first = await connect();
  const pending = client.command({
    type: "turn.send",
    sessionId: "group",
    text: "once",
    messageId: "message",
    historySource: "corax",
  });
  first.onclose?.();
  await assert.rejects(pending, /disconnected/);
  await assert.rejects(
    client.connect(undefined, true),
    /workspace_selection_failed/,
  );
  bootstrap("dev-second", "/another");
  await assert.rejects(
    client.connect(undefined, true),
    /workspace_selection_failed/,
  );
  assert.equal(sockets.length, 1);
  bootstrap("dev-second");
  await Promise.all([
    client.connect(undefined, true),
    client.connect(undefined, true),
  ]);
  assert.deepEqual(calls, ["dev-first", "dev-second", "dev-second"]);
  assert.equal(client.instanceId, "dev-second");
  assert.equal(sockets.length, 2);
  assert.deepEqual(sockets[1].sent, []);
  first.onclose?.();
  assert.equal(states.at(-1)?.[0], "ready");
  client.disconnect();
  answer = { instanceId: "dev-second" };
  await assert.rejects(
    client.connect(undefined, true),
    /unsupported_protocol_version/,
  );
  assert.equal(sockets.length, 2);
});

test("a cancelled shell restart cannot connect or rebind a newly selected workspace", async (t) => {
  const { client, connect, bootstrap, sockets } = setup(t);
  bootstrap("dev-first");
  await connect();
  client.disconnect();
  let resolve!: (value: string) => void;
  const pending = new Promise<string>((r) => {
    resolve = r;
  });
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: () => pending } });
  const reconnect = client.connect(undefined, true);
  client.disconnect();
  bootstrap("dev-other", "/another");
  await client.connect("/another");
  resolve("dev-stale");
  await assert.rejects(reconnect, /connection_superseded/);
  assert.equal(sockets.length, 2);
  assert.equal(client.workspace, "/another");
  assert.equal(client.instanceId, "dev-other");
});

test("an added project cannot fall back to the primary connection or cross workspace boundaries", async (t) => {
  const { client: primary, connect, sockets } = setup(t);
  await connect();
  const primaryAlive = primary.connectionGuard();
  const slot = { key: "dev-" + "b".repeat(32), path: "/project-b" };
  const extra = new CoraxRunnerClient(slot);
  const calls: unknown[] = [];
  const reply = {
    ...ready,
    secretBearing: true,
    token: "1".repeat(48),
    workspace: "/workspace",
    scope: "workspace",
    instanceId: slot.key,
    port: 4311,
    codexVersion: "0.177.4",
  };
  Object.assign(window, {
    __TAURI_INTERNALS__: {
      invoke: async (command: string, args: unknown) => {
        assert.equal(command, "project_bootstrap");
        calls.push(args);
        return reply;
      },
    },
  });
  await assert.rejects(extra.connect(), /workspace_selection_failed/);
  reply.workspace = slot.path;
  reply.port = 4310;
  await assert.rejects(extra.connect(), /workspace_selection_failed/);
  assert.equal(sockets.length, 1);
  reply.port = 4311;
  await extra.connect();
  assert.equal(extra.workspace, slot.path);
  assert.equal(primary.workspace, "/workspace");
  extra.disconnect();
  await extra.connect(undefined, true);
  assert.deepEqual(calls.at(-1), { key: slot.key, previous: slot.key });
  extra.disconnect();
  assert.ok(primaryAlive());
  primary.disconnect();
});

test("starting without a project replaces the old binding and pins scope across reconnect", async (t) => {
  const { client, bootstrap, sockets } = setup(t);
  const cwd = "/home/example/.corax/instances/unassociated-workspace";
  Object.assign(window, {
    __TAURI_INTERNALS__: {
      invoke: async (command: string) => {
        if (command === "reconnect_runner") return "dev-new";
        assert.equal(command, "start_unassociated_conversation");
        return cwd;
      },
    },
  });
  await client.connect("/workspace");
  await client.startUnassociatedConversation();
  client.disconnect();
  bootstrap("dev-old", cwd, "workspace");
  await assert.rejects(client.connect(), /workspace_selection_failed/);
  bootstrap("dev-old", cwd, "unassociated");
  await client.connect();
  assert(client.unassociated && !client.providerScopeReady);
  sockets.at(-1)!.onclose?.();
  bootstrap("dev-new", cwd, "workspace");
  await assert.rejects(
    client.connect(undefined, true),
    /workspace_selection_failed/,
  );
  bootstrap("dev-new", cwd, "unassociated");
  await client.connect(undefined, true);
  assert(client.unassociated);
  client.disconnect();
  bootstrap("dev-next", "/project", "workspace");
  await client.connect("/project");
  assert(!client.unassociated);
});
