import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import type { CoraxEvent } from "@corax/protocol";
import { SessionStream } from "../apps/desktop-ui/src/runner/session-stream.js";
import {
  observe,
  terminal,
  verifyReplay,
} from "./fixtures/continuity-observer.js";
import {
  withDelegationRunner,
  type Probe,
} from "./fixtures/delegation-runner.js";

let phase = "setup";
type Native = ReturnType<typeof observe>;

async function offlineCompletion(native: Native, turnId: string) {
  phase = "offline";
  assert(!native.finishes.has(turnId));
  const deadline = Date.now() + 90_000;
  while (!native.finishes.has(turnId)) {
    assert(!native.invalid() && Date.now() < deadline);
    await delay(30);
  }
  assert.equal(native.finishes.get(turnId), "completed");
}

async function restore(
  probe: Probe,
  sessionId: string,
  threadId: string,
  events: CoraxEvent[],
) {
  phase = "reopen";
  const { command } = probe;
  const opened = await command({ type: "session.open", sessionId });
  assert(
    opened.sessionId === sessionId &&
      opened.threadId === threadId &&
      opened.continuation === "live" &&
      opened.readOnly === false,
  );
  phase = "bad_cursor";
  const rejected = await command(
    { type: "session.replay", sessionId, lastSeq: Number.MAX_SAFE_INTEGER },
    "event_replay_incomplete",
  );
  assert(!rejected.events);
  phase = "resume";
  const cursor = events.at(-1)!.seq;
  let failed = false;
  const reads: number[] = [];
  const stream = new SessionStream(
    sessionId,
    threadId,
    cursor,
    (id, lastSeq) => {
      reads.push(lastSeq);
      return command({ type: "session.replay", sessionId: id, lastSeq });
    },
    (event) => events.push(event),
    () => {
      failed = true;
    },
  );
  try {
    await stream.restore();
    assert.equal(reads[0], cursor);
    assert(events.some((e) => e.seq > cursor && e.type === "message.delta"));
    assert.deepEqual(
      events.filter(terminal).map((e) => e.type),
      ["turn.completed"],
    );
    assert.equal(probe.events.length, 0);
    return { stream, reads, failed: () => failed };
  } catch (e) {
    stream.dispose();
    throw e;
  }
}

async function followup(
  probe: Probe,
  sessionId: string,
  events: CoraxEvent[],
  native: Native,
  restored: Awaited<ReturnType<typeof restore>>,
  marker: string,
) {
  phase = "followup";
  const { stream, reads } = restored;
  const before = reads.length;
  const { turnId } = await probe.command({
    type: "turn.send",
    sessionId,
    messageId: randomUUID(),
    text: "No tools or files. Return only the reference from my first request.",
  });
  assert(turnId);
  phase = "gap";
  let skipped: CoraxEvent | undefined;
  let next = 0;
  await probe.wait(() => {
    while (next < probe.events.length) {
      const event = probe.events[next++];
      if (!skipped && event.turnId === turnId && event.type === "message.delta")
        skipped = event;
      else stream.receive(event);
    }
    return (
      restored.failed() ||
      native.invalid() ||
      events.some((e) => e.turnId === turnId && terminal(e))
    );
  }, 90_000);
  assert(!restored.failed() && !native.invalid() && skipped);
  const missing = skipped;
  assert.equal(reads[before], missing.previousSessionSeq ?? missing.seq - 1);
  assert.deepEqual(
    events.filter((e) => e.seq === missing.seq),
    [missing],
  );
  const turn = events.filter((e) => e.turnId === turnId);
  assert.equal(
    turn
      .filter((e) => e.type === "message.delta")
      .map((e) => e.payload.delta)
      .join("")
      .trim(),
    marker,
  );
  assert.equal(native.finishes.get(turnId), "completed");
  return turnId;
}

async function main() {
  assert.equal(process.argv.length, 2);
  await withDelegationRunner(async (first, codex, workspace, reconnect) => {
    const marker = "F1_" + randomUUID().replaceAll("-", "").slice(0, 16);
    const native = observe(marker);
    codex.on("notification", native.notification);
    codex.on("request", native.fail);
    try {
      phase = "first_turn";
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      const { sessionId, threadId } = await first.command({
        type: "session.create",
      });
      assert(sessionId && threadId && codex.threadModel(threadId));
      const requestId = randomUUID();
      const request = {
        type: "turn.send",
        sessionId,
        messageId: randomUUID(),
        text: `No tools or files. Remember this reference for later: ${marker}. Start immediately with a numbered list from 1 to 45, writing the words continuous output on each line. Do not repeat the reference now.`,
      } as const;
      const { turnId } = await first.command(request, undefined, requestId);
      assert(turnId);
      phase = "stream";
      await first.wait(
        () =>
          native.invalid() ||
          first.events.some(
            (e) =>
              terminal(e) ||
              (e.turnId === turnId &&
                e.type === "message.delta" &&
                typeof e.payload.delta === "string" &&
                e.payload.delta.trim()),
          ),
        90_000,
      );
      assert(!native.invalid() && !first.events.some(terminal));
      const second = await reconnect(() => offlineCompletion(native, turnId));
      assert(!first.events.some(terminal));
      const events = [...first.events];
      const resumed = await restore(second, sessionId, threadId, events);
      try {
        phase = "receipt";
        assert.equal(
          (await second.command(request, undefined, requestId)).turnId,
          turnId,
        );
        assert.equal((await second.command(request)).turnId, turnId);
        assert.equal(second.events.length, 0);
        assert.deepEqual(native.starts, [turnId]);
        await verifyReplay(
          { command: second.command, events },
          sessionId,
          threadId,
        );
        const recovered = events.length - first.events.length;
        const next = await followup(
          second,
          sessionId,
          events,
          native,
          resumed,
          marker,
        );
        phase = "verify";
        assert.notEqual(turnId, next);
        assert.deepEqual(native.starts, [turnId, next]);
        assert.deepEqual(native.inputTurns, native.starts);
        assert.deepEqual(native.inputs, [true, false]);
        assert.deepEqual([...native.threads], [threadId]);
        assert.deepEqual(
          events.filter(terminal).map((e) => e.type),
          ["turn.completed", "turn.completed"],
        );
        assert.deepEqual(
          events.filter((e) => e.type === "turn.started").map((e) => e.turnId),
          native.starts,
        );
        assert.equal(
          events.filter((e) => e.type === "message.created").length,
          2,
        );
        await verifyReplay(
          { command: second.command, events },
          sessionId,
          threadId,
        );
        assert(!native.invalid() && !resumed.failed());
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        console.log({
          model: codex.threadModel(threadId),
          groups: 1,
          turns: 2,
          beforeClose: first.events.length,
          recovered,
          total: events.length,
          incrementalReads: resumed.reads.length,
          duplicateReceipts: 2,
          offlineCompletion: true,
          gapRepaired: true,
          replayMatched: true,
          files: 0,
        });
        phase = "cleanup";
      } finally {
        resumed.stream.dispose();
      }
    } finally {
      codex.off("notification", native.notification);
      codex.off("request", native.fail);
    }
  });
}
main().catch(() => {
  console.error("reconnect probe failed:", phase);
  process.exitCode = 1;
});
