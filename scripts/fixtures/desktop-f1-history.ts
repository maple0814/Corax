import assert from "node:assert/strict";
import { decodeEventRow } from "../../apps/runner/src/persistence/event-row.js";
import { restartSnapshot } from "./native-restart-history.js";
import { returnedDatabase } from "./project-probe.js";
import { f1ToolEvents } from "./desktop-f1-tool.js";
import {
  hash,
  isBluePrefix,
  reference,
  verifyWindowPrefix,
  type WindowCheckpoint,
  type WindowContract,
} from "./desktop-f1-contract.js";

// Every check reads the closed project database. Restrict the reference to the
// three known public requests and the verified output alphabet of this run.
export function windowHistory(
  workspace: string,
  c: WindowContract,
  phase: "A" | "B" | "continued",
  previous?: WindowCheckpoint,
) {
  const identity = returnedDatabase(workspace);
  const { history: h, owners } = restartSnapshot(workspace, true);
  const other = phase === "B",
    resumed = phase === "continued";
  assert.equal(resumed, !!previous, "history_checkpoint_required");
  const questions = other
    ? [c.second]
    : resumed
      ? [...c.first, c.reopen]
      : c.first;
  const expected = questions.map((_, i) =>
    i === 1 ? "interrupted" : "completed",
  );
  assert(
    h &&
      h.groups.length === (other ? 1 : 6) &&
      h.threads.length === h.groups.length &&
      owners.every((row) => row.status === "exited"),
  );
  assert(
    h.events.length > 0 &&
      h.events.length <= 2048 &&
      h.bindings.length === (resumed ? 2 : 1),
  );
  const events = h.events.map((row, i) => {
    assert.equal(row.seq, i + 1);
    return decodeEventRow(row, i);
  });
  const { sessionId, threadId } = events[0];
  const log = events.filter((event) => event.sessionId === sessionId);
  assert(
    new Set(h.groups.map((group) => group.conversation_id)).size ===
      h.groups.length &&
      new Set(h.threads.map((thread) => thread.codex_thread_id)).size ===
        h.threads.length &&
      events.every((event) =>
        h.groups.some((group) => group.conversation_id === event.sessionId),
      ),
    "history_group_ownership",
  );
  assert(
    threadId &&
      log[0].type === "session.started" &&
      log[0].payload.historySource === "corax",
  );
  const mainThreads = h.threads.filter(
    (thread) => thread.conversation_id === sessionId,
  );
  assert(
    mainThreads.length === 1 &&
      mainThreads[0].codex_thread_id === threadId &&
      h.bindings.every((binding) => binding.conversation_id === sessionId) &&
      h.receipts.every((receipt) => receipt.conversation_id === sessionId),
    "main_history_ownership",
  );
  const blank = h.groups.filter((group) => group.conversation_id !== sessionId);
  assert.equal(blank.length, other ? 0 : 5);
  for (const group of blank) {
    const id = group.conversation_id;
    const thread = h.threads.filter((row) => row.conversation_id === id);
    const local = events.filter((event) => event.sessionId === id);
    assert(
      thread.length === 1 &&
        local.length === 1 &&
        local[0].threadId === thread[0].codex_thread_id &&
        local[0].type === "session.started" &&
        local[0].payload.historySource === "corax" &&
        !h.turns.some((turn) => turn.thread_id === thread[0].thread_id) &&
        !h.bindings.some((binding) => binding.conversation_id === id) &&
        !h.receipts.some((receipt) => receipt.conversation_id === id),
      "blank_history_has_no_execution",
    );
  }
  assert(
    log.every(
      (e) =>
        e.threadId === threadId &&
        e.sessionId === sessionId &&
        !/^(approval|plan|run|workflow|history|runner)\./.test(e.type) &&
        (resumed || !e.type.startsWith("activity.")),
    ),
  );
  assert(!JSON.stringify(events).includes(other ? c.a : c.b));
  const users = log.filter((e) => e.type === "message.created");
  const turns = log.filter((e) => e.type === "turn.started");
  const ends = log.filter((e) =>
    /^turn\.(completed|interrupted|failed)$/.test(e.type),
  );
  assert.deepEqual(
    users.map((e) => e.payload.text),
    questions,
  );
  assert.deepEqual(
    h.turns.map((t) => t.status),
    expected,
  );
  assert.equal(turns.length, questions.length);
  assert.equal(new Set(turns.map((e) => e.turnId)).size, turns.length);
  assert.equal(ends.length, turns.length);
  const toolEnd = resumed
    ? f1ToolEvents(log, turns[3].turnId!, String(turns[3].payload.nativeThread))
    : undefined;
  assert.equal(h.receipts.length, turns.length + h.bindings.length);
  assert.equal(
    new Set(h.bindings.map((b) => b.native_id)).size,
    h.bindings.length,
  );
  assert(
    h.bindings.every(
      (b) => b.persistence === "persistent" && b.native_id !== threadId,
    ),
  );
  const stops = log.filter((e) => e.type === "turn.interrupt_requested");
  assert.deepEqual(
    stops.map((e) => e.turnId),
    other ? [] : [turns[1].turnId],
  );
  const answers = turns.map((e, i) => {
    const index = i === 3 ? 1 : 0;
    assert(
      e.turnId &&
        h.turns[i].thread_id === mainThreads[0].thread_id &&
        e.turnId === h.turns[i].turn_id &&
        ends[i].turnId === e.turnId &&
        ends[i].type === "turn." + expected[i],
    );
    assert(
      users[i].seq < e.seq &&
        e.seq < ends[i].seq &&
        (!i || ends[i - 1].seq < users[i].seq),
    );
    assert(
      e.payload.model === c.models[index] &&
        e.payload.nativeThread === h.bindings[index].native_id,
    );
    assert(
      e.payload.messageId === users[i].payload.messageId &&
        h.receipts.some(
          (r) =>
            r.conversation_id === sessionId &&
            r.message_id === "send:" + e.payload.messageId &&
            r.turn_id === e.turnId,
        ),
    );
    const deltas = log.filter(
      (d) => d.turnId === e.turnId && d.type === "message.delta",
    );
    assert(
      deltas.length &&
        deltas.every(
          (d) =>
            d.seq > e.seq &&
            d.seq < ends[i].seq &&
            typeof d.payload.delta === "string",
        ),
    );
    if (i === 1)
      assert(deltas[0].seq < stops[0].seq && stops[0].seq < ends[1].seq);
    const answerDeltas = deltas.filter((d) => i !== 3 || d.seq > toolEnd!.seq);
    // The desktop fixture may publish a separate whitespace-only assistant
    // prelude. Keep that delta in Corax public history because it is a
    // persisted fact. Validate the visible answer alphabet after removing
    // only leading blank deltas. Spaces inside a real streamed response stay
    // part of the recorded answer.
    const answer = answerDeltas.map((d) => d.payload.delta).join("");
    const visibleDeltas = [...answerDeltas];
    while (
      visibleDeltas.length &&
      !String(visibleDeltas[0].payload.delta).trim()
    )
      visibleDeltas.shift();
    const visibleAnswer = visibleDeltas.map((d) => d.payload.delta).join("");
    if (i === 1) assert(isBluePrefix(visibleAnswer));
    return answer;
  });
  if (other) assert(answers[0].trim() === "STORED");
  if (resumed) assert(answers[3].trim() === c.a + " " + c.rule);
  const history = other ? undefined : reference(c, answers.slice(0, 3));
  const snapshot = (n: number) =>
    hash(JSON.stringify([identity, h.events.slice(0, n)]));
  return {
    sessionId,
    threadId,
    history,
    events: log.length,
    carriers: h.bindings.map((b) => b.native_id),
    checkpoint: snapshot(events.length),
    eventCount: events.length,
    prefix: previous
      ? verifyWindowPrefix(identity, h.events, previous, users[3].seq)
      : snapshot(events.length),
    owners: owners.length,
  };
}
