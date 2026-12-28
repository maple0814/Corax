import test from "node:test";
import assert from "node:assert/strict";
import {
  handoffTool,
  remoteRef,
  type CoraxCommandResult,
} from "@corax/protocol";
import {
  HandoffDecision,
  type Review,
} from "../src/features/workbench/handoff-decision.js";

const command = {
  type: "agent.handoff",
  target: "codex",
  sessionId: "selected",
} as const;
const handoff = {
  target: "codex",
  summary: "private to selected",
  throughSeq: 21,
  truncated: false,
  digest: "d".repeat(64),
};
const result = { ok: true, sessionId: command.sessionId, handoff };

test("retiring a loading preview frees the sender before either response and cannot interrupt a new review", async () => {
  for (const failure of [false, true]) {
    const gate = new HandoffDecision();
    let release!: () => void;
    const old = gate.request(
      command,
      () =>
        new Promise((resolve, reject) => {
          release = () =>
            failure ? reject(new Error("stale preview")) : resolve(result);
        }),
      () => true,
      () => assert.fail("retired preview was displayed"),
    );
    gate.invalidate();
    const retired = await Promise.race([
      old,
      new Promise<string>((resolve) => setImmediate(() => resolve("blocked"))),
    ]);
    assert.equal(retired, undefined);
    let review: Review | undefined;
    const fresh = gate.request(
      command,
      async () => result,
      () => true,
      (value) => (review = value),
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(review);
    const current = review;
    release();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(review, current);
    current.resolve(true);
    assert.deepEqual(await fresh, { main: "codex", handoff: handoff.digest });
    assert.equal(review, undefined);
  }
});

test("a tool offer needs its own one-time choice, current scope and an eligible draft", async () => {
  const target = remoteRef("00000000-0000-4000-8000-000000000002", "helper");
  const digest = "b".repeat(64);
  const remote = {
    ...result,
    handoff: { ...handoff, target },
    handoffToolDigest: digest,
  };
  const gate = new HandoffDecision();
  const decide = (
    choice: boolean | typeof handoffTool,
    enabled = true,
    offer: string | undefined = digest,
    invalidate = false,
  ) =>
    gate.request(
      { ...command, target },
      async () => ({ ...remote, handoffToolDigest: offer }),
      () => true,
      (r) => {
        if (!r) return;
        assert.equal(r.toolAvailable, enabled && offer === digest);
        if (invalidate) gate.invalidate();
        r.resolve(choice);
      },
      enabled,
    );
  assert.deepEqual(await decide(true), {
    main: target,
    handoff: handoff.digest,
  });
  assert.deepEqual(await decide(handoffTool), {
    main: target,
    handoff: digest,
    handoffTool,
  });
  assert.equal(await decide(false), false);
  assert.equal(await decide(handoffTool, true, digest, true), undefined);
  await assert.rejects(decide(handoffTool, false), /capability_unavailable/);
  await assert.rejects(
    decide(handoffTool, true, handoff.digest),
    /capability_unavailable/,
  );
  await assert.rejects(decide(handoffTool, true, ""), /capability_unavailable/);
});

test("changing scope before a handoff response discards successes and failures, even when the old agent is selected again", async () => {
  for (const failure of [false, true]) {
    const gate = new HandoffDecision();
    const shown: (Review | undefined)[] = [];
    let respond!: (value: CoraxCommandResult) => void;
    let fail!: (e: Error) => void;
    const wait = new Promise<CoraxCommandResult>((resolve, reject) => {
      respond = resolve;
      fail = reject;
    });
    const stale = gate.request(
      command,
      () => wait,
      () => true,
      (v) => shown.push(v),
    );
    gate.invalidate();
    const fresh = gate.request(
      command,
      async () => result,
      () => true,
      (v) => {
        shown.push(v);
        v?.resolve(true);
      },
    );
    if (failure) fail(new Error("previous instance"));
    else respond(result);
    assert.equal(await stale, undefined);
    assert.deepEqual(await fresh, { main: "codex", handoff: handoff.digest });
    assert.equal(shown.length, 2);
    assert.equal(shown[0]?.preview, handoff);
    assert.equal(shown[1], undefined);
  }
});

test("late approval after disconnect, supersession or cancel cannot authorize a send", async () => {
  for (const phase of ["disconnect", "new selection", "cancel", "unmount"]) {
    const gate = new HandoffDecision();
    let connected = true;
    let notify!: (value: Review) => void;
    const visible = new Promise<Review>((resolve) => {
      notify = resolve;
    });
    const pending = gate.request(
      command,
      async () => result,
      () => connected,
      (v) => {
        if (v) notify(v);
      },
    );
    const review = await visible;
    if (phase === "disconnect") connected = false;
    if (phase === "new selection" || phase === "unmount") gate.invalidate();
    if (phase !== "unmount") review.resolve(phase !== "cancel");
    assert.equal(await pending, phase === "cancel" ? false : undefined);
  }
});

test("preview from another session or target never opens a confirmation", async () => {
  for (const response of [
    { ...result, sessionId: "other" },
    { ...result, handoff: { ...handoff, target: "different" } },
  ]) {
    const gate = new HandoffDecision();
    await assert.rejects(
      gate.request(
        command,
        async () => response,
        () => true,
        () => assert.fail("wrong preview"),
      ),
      /binding_changed/,
    );
  }
});
