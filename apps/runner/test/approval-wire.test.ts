import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import { CodexAppServer } from "../src/codex/app-server.js";
import {
  sendCommand,
  startPortFixture,
  waitForMessage,
} from "./fixtures/runner-server.js";

async function launch(t: TestContext, mode: string, text = "fixture") {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-approval-test-")),
  );
  const workspace = join(root, "workspace");
  const capture = join(root, "capture");
  const sideEffectPath = join(root, "side-effect.txt");
  const sideEffectLog = join(root, "side-effect.log");
  mkdirSync(workspace);
  copyFileSync(
    new URL("./fixtures/codex-stdio.mjs", import.meta.url),
    join(workspace, "app-server"),
  );
  writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module" }));
  const codex = new CodexAppServer({
    cwd: workspace,
    executable: process.execPath,
    env: {
      PATH: process.env.PATH,
      CORAX_APP_SERVER_TEST_MODE: mode,
      CORAX_CAPTURE_PATH: capture,
      CORAX_SIDE_EFFECT_PATH: sideEffectPath,
      CORAX_SIDE_EFFECT_LOG: sideEffectLog,
    },
  });
  const f = await startPortFixture(root, workspace, "dev-approval-test", codex);
  t.after(() => f.close());
  const created = await sendCommand(f, "create", { type: "session.create" });
  assert(created.ok && created.sessionId && created.threadId);
  const sessionId = created.sessionId;
  if (text.startsWith("/skill")) {
    const enabled = await sendCommand(f, "enable", {
      type: "extension.manage",
      action: "enable",
    });
    assert(enabled.ok);
  }
  const events: CoraxEvent[] = [];
  f.socket.on("message", (data) => {
    const { event } = JSON.parse(data.toString());
    if (isCoraxEvent(event)) events.push(event);
  });
  const wait = (type: CoraxEvent["type"]) =>
    waitForMessage(f.socket, () => events.some((e) => e.type === type));
  return {
    f,
    sessionId,
    events,
    codex,
    capture,
    wait,
    sideEffectPath,
    sideEffectLog,
    created,
  };
}
async function open(t: TestContext, mode: string, text = "fixture") {
  const {
    f,
    sessionId,
    events,
    codex,
    capture,
    wait,
    sideEffectPath,
    sideEffectLog,
    created,
  } = await launch(t, mode, text);
  // The stdio fixture implements Plan even on hosts where the installed CLI
  // has no verified Plan capability. Exercise the same wire contract there.
  if (text.startsWith("/plan") && process.platform !== "darwin")
    t.mock.getter(codex, "nativePlan", () => true);
  const turnCommand = {
    type: "turn.send" as const,
    sessionId,
    text,
  };
  const requested = wait("approval.requested");
  const turn = await sendCommand(f, "send", turnCommand);
  await requested;
  assert(turn.ok && turn.turnId);
  const card = events.find((e) => e.type === "approval.requested")!.payload;
  const decide = (decision: "cancel" | "decline" | "accept") =>
    sendCommand(f, decision, {
      type: "approval.respond",
      sessionId,
      approvalId: String(card.approvalId),
      decision,
    });
  const frames = async () => {
    // Reading a subsequent RPC reply proves the child consumed all earlier lines.
    await codex.listModels();
    return readFileSync(capture, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            id?: number;
            method?: string;
            error?: { code: number };
            result?: unknown;
            params?: unknown;
          },
      );
  };
  const stop = async () => {
    const result = await sendCommand(f, "stop", {
      type: "turn.interrupt",
      sessionId,
    });
    assert(result.ok);
    const wire = await frames();
    assert.deepEqual(
      wire.filter((x) => x.method === "turn/interrupt").map((x) => x.params),
      [{ threadId: created.threadId, turnId: turn.turnId }],
    );
    if (!events.some((e) => e.type === "turn.interrupted"))
      await wait("turn.interrupted");
    assert.throws(
      () => codex.respondToServerRequest(42, { decision: "decline" }),
      /codex_protocol_error/,
    );
    const replay = await sendCommand(f, "history", {
      type: "session.replay",
      sessionId,
      lastSeq: 0,
    });
    assert(replay.ok && "events" in replay && Array.isArray(replay.events));
    const approvals = (e: CoraxEvent) => e.type.startsWith("approval.");
    assert.deepEqual(replay.events.filter(approvals), events.filter(approvals));
    return wire.filter((x) => x.id === 42);
  };
  return {
    card,
    events,
    decide,
    frames,
    repeatSend: () => sendCommand(f, "send", turnCommand),
    replayHistory: () =>
      sendCommand(f, "history", {
        type: "session.replay",
        sessionId,
        lastSeq: 0,
      }),
    stop,
    sideEffectLog,
    sideEffectPath,
    turn,
    wait,
  };
}

test("replaying turn.send during a pending native file approval reuses its turn", async (t) => {
  const {
    card,
    events,
    decide,
    frames,
    repeatSend,
    replayHistory,
    turn,
    wait,
  } = await open(t, "approval_offer_file", "create one fixture file");
  assert.equal(card.kind, "file_change");

  const replayedTurn = await repeatSend();
  assert.deepEqual(replayedTurn, turn);

  const terminal = wait("turn.completed");
  assert.equal((await decide("accept")).ok, true);
  await terminal;

  const wire = await frames();
  assert.equal(wire.filter((frame) => frame.method === "turn/start").length, 1);
  assert.deepEqual(
    wire
      .filter((frame) => frame.id === 42 && frame.method === undefined)
      .map((frame) => frame.result),
    [{ decision: "accept" }],
  );
  assert.equal(
    events.filter(
      (event) => event.type === "turn.started" && event.turnId === turn.turnId,
    ).length,
    1,
  );
  assert.equal(
    events.filter(
      (event) =>
        event.type === "approval.requested" && event.turnId === turn.turnId,
    ).length,
    1,
  );
  assert.deepEqual(
    events
      .filter(
        (event) =>
          event.type === "approval.resolved" && event.turnId === turn.turnId,
      )
      .map((event) => [event.payload.status, event.payload.decision]),
    [["responded", "accept"]],
  );
  assert.equal(
    events.filter(
      (event) =>
        event.type === "turn.completed" && event.turnId === turn.turnId,
    ).length,
    1,
  );

  const history = await replayHistory();
  assert(history.ok && "events" in history && Array.isArray(history.events));
  const relevantTypes = new Set([
    "turn.started",
    "approval.requested",
    "approval.resolved",
    "turn.completed",
  ]);
  const relevant = (event: CoraxEvent) => relevantTypes.has(event.type);
  assert.deepEqual(history.events.filter(relevant), events.filter(relevant));
});

test("replaying an approved native file turn does not repeat its fixture side effect", async (t) => {
  const {
    card,
    decide,
    events,
    frames,
    repeatSend,
    replayHistory,
    sideEffectLog,
    sideEffectPath,
    turn,
    wait,
  } = await open(
    t,
    "approval_offer_file_side_effect",
    "create one fixture file",
  );
  assert.equal(card.kind, "file_change");

  const pendingReplay = await repeatSend();
  assert.deepEqual(pendingReplay, turn);

  const terminal = wait("turn.completed");
  assert.equal((await decide("accept")).ok, true);
  await terminal;

  assert.equal(
    readFileSync(sideEffectPath, "utf8"),
    "corax-native-fixture-sentinel\n",
  );
  assert.deepEqual(readFileSync(sideEffectLog, "utf8").trim().split("\n"), [
    "accepted",
  ]);

  const completedReplay = await repeatSend();
  assert.deepEqual(completedReplay, turn);
  assert.equal(
    (await decide("decline")).error?.code,
    "approval_already_resolved",
  );

  const wire = await frames();
  assert.equal(wire.filter((frame) => frame.method === "turn/start").length, 1);
  assert.equal(
    wire.filter((frame) => frame.id === 42 && frame.method === undefined)
      .length,
    1,
  );
  assert.equal(
    events.filter(
      (event) => event.type === "turn.started" && event.turnId === turn.turnId,
    ).length,
    1,
  );
  assert.equal(
    events.filter(
      (event) =>
        event.type === "approval.requested" && event.turnId === turn.turnId,
    ).length,
    1,
  );
  assert.equal(
    events.filter(
      (event) =>
        event.type === "approval.resolved" && event.turnId === turn.turnId,
    ).length,
    1,
  );
  assert.equal(
    events.filter(
      (event) =>
        event.type === "turn.completed" && event.turnId === turn.turnId,
    ).length,
    1,
  );

  const history = await replayHistory();
  assert(history.ok && "events" in history && Array.isArray(history.events));
  assert.deepEqual(
    history.events.filter((event) =>
      [
        "turn.started",
        "approval.requested",
        "approval.resolved",
        "turn.completed",
      ].includes(event.type),
    ),
    events.filter((event) =>
      [
        "turn.started",
        "approval.requested",
        "approval.resolved",
        "turn.completed",
      ].includes(event.type),
    ),
  );
  assert.deepEqual(readFileSync(sideEffectLog, "utf8").trim().split("\n"), [
    "accepted",
  ]);
});

for (const kind of ["command", "file"] as const) {
  test(`an exact native ${kind} approval is explicitly accepted once through Runner`, async (t) => {
    const { card, events, decide, frames, wait } = await open(
      t,
      `approval_offer_${kind}`,
    );
    assert.equal(card.kind, kind === "file" ? "file_change" : "command");
    assert.equal(card.canAccept, true);
    assert.deepEqual(card.availableDecisions, ["accept", "decline", "cancel"]);
    const terminal = wait("turn.completed");
    const accepted = await decide("accept");
    assert.equal(accepted.ok, true);
    await terminal;
    assert.equal(
      (await decide("decline")).error?.code,
      "approval_already_resolved",
    );
    const wire = await frames();
    assert.deepEqual(
      wire.filter((f) => f.id === 42).map((f) => f.result),
      [{ decision: "accept" }],
    );
    assert.deepEqual(
      events
        .filter((e) => e.type === "approval.resolved")
        .map((e) => [e.payload.status, e.payload.decision]),
      [["responded", "accept"]],
    );
    assert(events.some((e) => e.type === "turn.completed"));
  });

  test(`expanded native ${kind} approval remains decline-only`, async (t) => {
    const { card, events, decide, frames, wait } = await open(
      t,
      `approval_expanded_${kind}`,
    );
    assert.equal(card.kind, kind === "file" ? "file_change" : "command");
    assert.equal(card.canAccept, false);
    assert.deepEqual(card.availableDecisions, ["decline", "cancel"]);
    const blocked = await decide("accept");
    assert.equal(blocked.error?.code, "approval_scope_not_supported");
    assert.deepEqual(
      (await frames()).filter((f) => f.id === 42),
      [],
    );
    assert(!events.some((e) => e.type === "approval.resolved"));
    const terminal = wait("turn.completed");
    assert.equal((await decide("decline")).ok, true);
    await terminal;
    assert.equal(
      (await decide("cancel")).error?.code,
      "approval_already_resolved",
    );
    const wire = await frames();
    assert.deepEqual(
      wire.filter((f) => f.id === 42).map((f) => f.result),
      [{ decision: "decline" }],
    );
    assert.deepEqual(
      events
        .filter((e) => e.type === "approval.resolved")
        .map((e) => [e.payload.status, e.payload.decision]),
      [["responded", "decline"]],
    );
  });
}

if (process.platform !== "darwin") {
  test("an unavailable native Plan rejects the turn before requesting tool approval", async (t) => {
    const { f, sessionId, events } = await launch(t, "approval_offer_file");
    const rejected = await sendCommand(f, "plan", {
      type: "turn.send",
      sessionId,
      text: "/plan inspect",
    });
    assert.equal(rejected.error?.code, "capability_unavailable");
    assert(
      !events.some(
        (e) => e.type === "approval.requested" || e.type === "turn.started",
      ),
    );
  });
}
for (const text of ["/plan inspect", "/skill review inspect"]) {
  test(`${text} never authorizes a native write, even when the runtime offers it`, async (t) => {
    const { card, decide, frames, wait } = await open(
      t,
      "approval_offer_file",
      text,
    );
    assert.equal(card.canAccept, false);
    assert.deepEqual(card.availableDecisions, ["decline", "cancel"]);
    assert.equal(
      (await decide("accept")).error?.code,
      "approval_scope_not_supported",
    );
    assert.deepEqual(
      (await frames()).filter((frame) => frame.id === 42),
      [],
    );
    const terminal = wait("turn.completed");
    assert((await decide("decline")).ok);
    await terminal;
    assert.deepEqual(
      (await frames())
        .filter((frame) => frame.id === 42)
        .map((frame) => frame.result),
      [{ decision: "decline" }],
    );
  });
}

test("a conflicting pending RPC fails its card and writes one error without a later decision", async (t) => {
  const { events, decide, frames, stop } = await open(t, "approval_conflict");
  await frames();
  const result = await decide("decline");
  const replies = (await frames()).filter((x) => x.id === 42);
  assert.deepEqual(
    replies.map((r) => [r.error?.code, r.result]),
    [[-32600, undefined]],
  );
  assert.equal(result.error?.code, "approval_already_resolved");
  assert.deepEqual(await stop(), replies);
  assert.deepEqual(
    events
      .filter((e) => e.type.startsWith("approval."))
      .map((e) => [e.payload.status, e.payload.decision]),
    [
      ["requested", undefined],
      ["failed", undefined],
    ],
  );
});

test("a wrong-root terminal leaves the approval actionable exactly once on the wire", async (t) => {
  const { events, decide, frames, stop } = await open(t, "approval_root");
  await frames();
  assert((await decide("decline")).ok);
  const replies = await stop();
  assert.deepEqual(
    replies.map((r) => r.result),
    [{ decision: "decline" }],
  );
  assert.deepEqual(
    events
      .filter((e) => e.type === "approval.resolved")
      .map((e) => e.payload.status),
    ["responded"],
  );
});

test("decline-only command uses the bound native interrupt, never a cancel decision", async (t) => {
  const { card, events, decide, stop } = await open(t, "approval_decline");
  const result = await decide("cancel");
  assert.deepEqual(await stop(), []);
  assert.equal(result.error?.code, "approval_scope_not_supported");
  assert.equal(card.onlyDecision, "decline");
  assert.equal(
    events.find((e) => e.type === "approval.resolved")?.payload.status,
    "expired",
  );
});

test("an approval received before the turn/start reply is surfaced after turn confirmation", async (t) => {
  const { card, events, decide, frames, wait } = await open(
    t,
    "approval_before_start_reply",
  );
  assert.equal(card.kind, "command");
  assert.equal(card.onlyDecision, "decline");
  assert(
    events.findIndex((event) => event.type === "turn.started") <
      events.findIndex((event) => event.type === "approval.requested"),
  );

  const terminal = wait("turn.completed");
  assert.equal((await decide("decline")).ok, true);
  await terminal;
  assert.deepEqual(
    (await frames())
      .filter((frame) => frame.id === 42)
      .map((frame) => frame.result),
    [{ decision: "decline" }],
  );
  assert.deepEqual(
    events
      .filter((event) => event.type === "approval.resolved")
      .map((event) => [event.payload.status, event.payload.decision]),
    [["responded", "decline"]],
  );
});
