import { referencePrompt } from "../src/context/turn-input.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultPolicy,
  isCoraxCommand,
  isCoraxEvent,
  remoteRef,
  routePrompt,
} from "@corax/protocol";
import { readdirSync } from "node:fs";
import { setup, write } from "./fixtures/executor-choice.js";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";
import { turnRoute } from "../src/server/turn-route.js";
test("native commands never become Corax plans, quotations are plain chat and an unsupported operation cannot dispatch", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const { sessionId } = await sendCommand(f, "new", { type: "session.create" });
  assert(sessionId);
  for (const text of ["/plan", "/plan inspect", "/compact"]) {
    const command: Extract<
      import("@corax/protocol").CoraxCommand,
      { type: "turn.send" }
    > = { type: "turn.send", sessionId, text };
    assert.ok(isCoraxCommand(command));
    assert.equal(
      (await sendCommand(f, text, command)).error?.code,
      "capability_unavailable",
    );
    assert.equal(isCoraxCommand({ ...command, executor: "model" }), false);
  }
  assert.equal(f.codex.turnStarts, 0);
  assert.equal(
    turnRoute(f.codex, {
      type: "turn.send",
      sessionId,
      main: remoteRef("11111111-1111-1111-1111-111111111111", "same"),
      text: "/review inspect the current change",
    }),
    "capability_unavailable",
  );
  const nativeReview = await sendCommand(f, "review", {
    type: "turn.send",
    sessionId,
    text: "/review inspect the current change",
  });
  assert(nativeReview.turnId);
  assert.equal(f.codex.turnStarts, 1);
  f.codex.emitNotification("turn/completed", {
    threadId: "thread-1",
    turn: { id: nativeReview.turnId, status: "completed" },
  });
  assert.equal(routePrompt("> /corax orchestrate file"), "native");
  assert.equal(routePrompt("`/corax delegate file`"), "native");
  assert.equal(routePrompt("/corax orchestrate file"), "orchestrate");
  assert.equal(routePrompt("/corax unknown"), "invalid");
  assert.equal(
    (
      await sendCommand(f, "ordinary", {
        type: "turn.send",
        sessionId,
        text: "explain /plan",
      })
    ).ok,
    true,
  );
  assert.equal(f.codex.turnStarts, 2);
  f.codex.emitNotification("turn/completed", {
    threadId: "thread-1",
    turn: { id: "turn-2", status: "completed" },
  });
});

test("native Plan treats an embedded delegation as data, replays redacted content once, and cannot start an older approved write", async (t) => {
  const { f, port, store, sessionId, threadId, calls, propose } =
    await setup(t);
  Object.assign(port, { nativePlan: true, threadModel: () => "default" });
  const approved = await propose("/corax orchestrate create", [write]);
  assert(approved);
  const scope = {
    sessionId,
    revisionId: approved.revisionId,
    hash: approved.hash,
  };
  assert(
    (
      await sendCommand(f, "accept", {
        type: "plan.review",
        ...scope,
        decision: "approved",
      })
    ).ok,
  );
  assert(
    (
      await sendCommand(f, "auto", {
        type: "policy.set",
        policy: { ...defaultPolicy, mode: "auto" },
      })
    ).ok,
  );
  const requests: { prompt: string; mode?: string }[] = [];
  const start = port.startTurn.bind(port);
  port.startTurn = async (thread, prompt, selection, mode, references) => {
    requests.push({ prompt: referencePrompt(prompt, references ?? {}), mode });
    return start(thread, prompt, selection, mode, references);
  };
  const text = "/plan /corax orchestrate @executor create";
  const request = {
    type: "turn.send",
    sessionId,
    messageId: "mode-test",
    text,
  } as const;
  const { turnId } = await sendCommand(f, "task", request);
  assert(turnId);
  assert.equal((await sendCommand(f, "duplicate", request)).turnId, turnId);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].mode, "plan");
  assert(requests[0].prompt.endsWith("/corax orchestrate @executor create"));
  assert(
    !requests[0].prompt.includes("/plan") &&
      !requests[0].prompt.includes("Profiles:"),
  );
  assert.equal(
    (await sendCommand(f, "manual-start", { type: "run.start", ...scope }))
      .error?.code,
    "run_refused",
  );
  const keys = { threadId, turnId, itemId: "p" };
  const delta = (value: string, overrides: Record<string, unknown> = {}) =>
    f.codex.emitNotification("item/plan/delta", {
      ...keys,
      delta: value,
      ...overrides,
    });
  delta("foreign", { threadId: "other" });
  delta("late", { turnId: "old" });
  delta("wrong", { item: { id: "other", type: "plan" } });
  delta("Step one. to");
  delta("ken=hidden_example ");
  for (let i = 0; i < 2; i++) {
    f.codex.emitNotification("item/completed", {
      ...keys,
      item: { id: "p", type: "plan", text: "duplicate" },
    });
    f.codex.emitNotification("item/completed", {
      threadId,
      turnId,
      item: { id: "p2", type: "plan", text: "Two." },
    });
  }
  delta("late");
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "interrupted" },
  });
  const follow = await sendCommand(f, "after", {
    type: "turn.send",
    sessionId,
    text: "explain /plan",
  });
  assert(follow.turnId);
  delta("intrusion", { turnId: follow.turnId });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: follow.turnId, status: "completed" },
  });
  assert.equal(requests[1].mode, undefined);
  const events = store.listEvents(sessionId, 0).events;
  const reply = events.filter((e) => e.turnId === turnId);
  assert(reply.every(isCoraxEvent));
  assert.equal(
    reply.find((e) => e.type === "turn.started")?.payload.nativeMode,
    "plan",
  );
  assert.equal(
    reply.find((e) => e.type === "turn.interrupted")?.payload.nativeMode,
    "plan",
  );
  assert.equal(
    reply
      .filter((e) => e.type === "message.delta")
      .map((e) => e.payload.delta)
      .join(""),
    "Step one. token=[REDACTED] Two.",
  );
  assert(
    events.some((e) => e.type === "message.created" && e.payload.text === text),
  );
  assert(!JSON.stringify(events).includes("hidden_example"));
  assert(
    !events.some(
      (e) => e.turnId === follow.turnId && e.type === "message.delta",
    ),
  );
  assert.equal(store.latestPlan(sessionId)?.revision.hash, approved.hash);
  assert(
    !events.some((e) => e.type === "run.fact" || e.type === "plan.invalid"),
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(readdirSync(f.workspace), [".corax"]);
});

test("native Plan fails closed for missing models, unknown runtimes, empty tasks and text-only agents; a rejected turn never falls back", async (t) => {
  const { f, port, sessionId, send } = await setup(t);
  Object.assign(port, { nativePlan: true });
  const text = "/plan inspect";
  assert.equal((await send(text)).error?.code, "capability_unavailable");
  port.threadModel = () => "default";
  f.codex.identity.version = "unknown";
  assert.equal((await send(text)).error?.code, "capability_unavailable");
  f.codex.identity.version = "0.177.4";
  assert.equal((await send("/plan  ")).error?.code, "capability_unavailable");
  assert.equal(
    (
      await sendCommand(f, "remote", {
        type: "turn.send",
        sessionId,
        text,
        main: "remote:00000000-0000-0000-0000-000000000000:plain",
      })
    ).error?.code,
    "capability_unavailable",
  );
  assert.equal(f.codex.turnStarts, 0);
  f.codex.failStartTurn = "rpc_reject";
  const request = {
    type: "turn.send",
    sessionId,
    text,
    messageId: "rejected-plan",
  } as const;
  for (const id of ["first", "duplicate"])
    assert.equal(
      (await sendCommand(f, id, request)).error?.code,
      "turn_rejected",
    );
  assert.equal(f.codex.turnStarts, 1);
});
