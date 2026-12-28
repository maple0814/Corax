import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { type CoraxCommand, type CoraxEvent } from "@corax/protocol";
import type { Probe } from "./delegation-runner.js";
import { writePrompt } from "./native-write-observer.js";

const local = { historySource: "corax" } as const;
type Send = Extract<CoraxCommand, { type: "turn.send" }>;
export type WriteReceipt = {
  sessionId: string;
  threadId: string;
  turnId: string;
  requestId: string;
  request: Send;
  events: CoraxEvent[];
};

export async function beginWrite(
  probe: Probe,
  model: string,
): Promise<WriteReceipt> {
  const created = await probe.command({ type: "session.create", ...local });
  assert(created.sessionId && created.threadId);
  const request: Send = {
    type: "turn.send",
    ...local,
    sessionId: created.sessionId,
    messageId: randomUUID(),
    selection: { id: model, effort: "medium" },
    text: writePrompt,
  };
  const requestId = randomUUID();
  const result = await probe.command(request, undefined, requestId);
  assert(result.turnId && result.threadId === created.threadId);
  return {
    sessionId: created.sessionId,
    threadId: created.threadId,
    turnId: result.turnId,
    requestId,
    request,
    events: [],
  } satisfies WriteReceipt;
}

export async function checkWriteReceipt(probe: Probe, saved: WriteReceipt) {
  for (const requestId of [saved.requestId, randomUUID()]) {
    const result = await probe.command(saved.request, undefined, requestId);
    assert.equal(result.sessionId, saved.sessionId);
    assert.equal(result.threadId, saved.threadId);
    assert.equal(result.turnId, saved.turnId);
  }
}

export async function writeEvents(probe: Probe, saved: WriteReceipt) {
  const result = await probe.command({
    type: "session.replay",
    ...local,
    sessionId: saved.sessionId,
    lastSeq: 0,
  });
  assert(result.replayComplete && result.events);
  const events = result.events;
  assert.deepEqual(events.slice(0, saved.events.length), saved.events);
  assert.equal(events.filter((e) => e.type === "message.created").length, 1);
  for (const type of [
    "turn.started",
    "turn.completed",
    "approval.requested",
    "approval.resolved",
  ]) {
    const rows = events.filter((e) => e.type === type);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].turnId, saved.turnId);
  }
  assert(
    !events.some(
      (e) => e.type === "turn.failed" || e.type === "turn.interrupted",
    ),
  );
  const tools = events.filter((e) => e.type === "activity.updated");
  assert.equal(tools.length, 2);
  const approval = events.find((e) => e.type === "approval.requested")!;
  assert.deepEqual(
    tools.map((e) => [e.turnId, e.itemId, e.payload.kind, e.payload.status]),
    [
      [saved.turnId, approval.itemId, "file", "running"],
      [saved.turnId, approval.itemId, "file", "completed"],
    ],
  );
  const resolved = events.find((e) => e.type === "approval.resolved")!;
  assert.equal(resolved.payload.status, "responded");
  assert.equal(resolved.payload.decision, "accept");
  return events;
}

export function writeDatabase(path: string, saved: WriteReceipt) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const receipts = db
      .prepare("SELECT * FROM turn_receipt ORDER BY conversation_id,message_id")
      .all();
    const sends = receipts.filter(
      (r) => r.message_id === `send:${saved.request.messageId}`,
    );
    assert.equal(sends.length, 1);
    assert.equal(sends[0].conversation_id, saved.sessionId);
    assert.equal(sends[0].turn_id, saved.turnId);
    const turns = db.prepare("SELECT * FROM turn").all();
    assert.equal(turns.length, 1);
    assert.equal(turns[0].turn_id, saved.turnId);
    const approvals = db.prepare("SELECT * FROM approval").all();
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0].status, "responded");
    assert.equal(approvals[0].decision, "accept");
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM agent_binding").get()?.n,
      1,
    );
    const events = db
      .prepare("SELECT * FROM event ORDER BY seq LIMIT ?")
      .all(saved.events.length);
    assert.equal(events.length, saved.events.length);
    return { receipts, turns, approvals, events };
  } finally {
    db.close();
  }
}
