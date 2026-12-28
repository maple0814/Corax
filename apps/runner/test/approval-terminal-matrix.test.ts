import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import { database, harness } from "./fixtures/recovery-matrix.js";
import { waitForMessage } from "./fixtures/runner-server.js";

function approvalEvent(
  message: Record<string, unknown>,
  itemId: string,
): CoraxEvent | undefined {
  if (message.kind !== "event" || !isCoraxEvent(message.event)) return;
  const event = message.event;
  if (
    (event.type === "approval.requested" ||
      event.type === "approval.resolved") &&
    event.itemId === itemId
  )
    return event;
}

function approvalRequest(
  id: number,
  threadId: string,
  turnId: string,
  itemId: string,
) {
  return {
    id,
    method: "item/fileChange/requestApproval",
    params: {
      threadId,
      turnId,
      itemId,
      startedAtMs: Date.now(),
      grantRoot: null,
    },
  } as const;
}

test("native approval terminal outcomes persist and replay without reopening stale actions", async (t) => {
  const h = harness(t);
  const first = await h.launch();
  const events: CoraxEvent[] = [];
  first.socket.on("message", (data) => {
    const message: unknown = JSON.parse(data.toString());
    if (
      message &&
      typeof message === "object" &&
      "event" in message &&
      isCoraxEvent(message.event)
    )
      events.push(message.event);
  });

  const created = await first.send({ type: "session.create" });
  assert(created.sessionId && created.threadId);
  const turn = await first.send({
    type: "turn.send",
    sessionId: created.sessionId,
    text: "approval terminal matrix",
    messageId: "approval-terminal-matrix",
  });
  assert(turn.turnId);
  const other = await first.send({ type: "session.create" });
  assert(other.sessionId && other.sessionId !== created.sessionId);

  const requestApproval = async (id: number, itemId: string) => {
    const requested = waitForMessage(first.socket, (message) => {
      const event = approvalEvent(message, itemId);
      return event?.type === "approval.requested";
    });
    h.agent.emitServerRequest(
      approvalRequest(id, created.threadId!, turn.turnId!, itemId),
    );
    const message = await requested;
    const event = approvalEvent(message, itemId);
    assert(event?.type === "approval.requested");
    const approvalId = event.payload.approvalId;
    assert(typeof approvalId === "string");
    return approvalId;
  };

  const cancelledId = await requestApproval(71, "cancelled-item");
  const wrongSessionId = await requestApproval(72, "wrong-session-item");
  const expiringId = await requestApproval(73, "expiring-item");

  const cancelled = await first.send({
    type: "approval.respond",
    sessionId: created.sessionId,
    approvalId: cancelledId,
    decision: "cancel",
  });
  assert.equal(cancelled.ok, true);
  assert.equal(
    (
      await first.send({
        type: "approval.respond",
        sessionId: created.sessionId,
        approvalId: cancelledId,
        decision: "cancel",
      })
    ).error?.code,
    "approval_already_resolved",
  );
  const reusedItemId = await requestApproval(74, "cancelled-item");
  assert.equal(
    (
      await first.send({
        type: "approval.respond",
        sessionId: created.sessionId,
        approvalId: reusedItemId,
        decision: "decline",
      })
    ).ok,
    true,
  );

  assert.equal(
    (
      await first.send({
        type: "approval.respond",
        sessionId: other.sessionId,
        approvalId: wrongSessionId,
        decision: "decline",
      })
    ).error?.code,
    "approval_not_found",
  );
  const declined = await first.send({
    type: "approval.respond",
    sessionId: created.sessionId,
    approvalId: wrongSessionId,
    decision: "decline",
  });
  assert.equal(declined.ok, true);

  const wrongTurnId = await requestApproval(75, "wrong-turn-item");
  h.agent.emitNotification("turn/completed", {
    threadId: created.threadId,
    turn: { id: "other-turn", status: "completed" },
  });
  assert(
    !events.some(
      (event) =>
        event.type === "approval.resolved" &&
        event.payload.approvalId === wrongTurnId,
    ),
  );
  assert.equal(
    (
      await first.send({
        type: "approval.respond",
        sessionId: created.sessionId,
        approvalId: wrongTurnId,
        decision: "decline",
      })
    ).ok,
    true,
  );

  const expiredEvent = waitForMessage(first.socket, (message) => {
    const event = approvalEvent(message, "expiring-item");
    return event?.type === "approval.resolved";
  });
  const completedEvent = waitForMessage(
    first.socket,
    (message) =>
      message.kind === "event" &&
      isCoraxEvent(message.event) &&
      message.event.type === "turn.completed" &&
      message.event.turnId === turn.turnId,
  );
  h.agent.emitNotification("turn/completed", {
    threadId: created.threadId,
    turn: { id: turn.turnId, status: "completed" },
  });
  const expiryMessage = await expiredEvent;
  await completedEvent;
  const expired = approvalEvent(expiryMessage, "expiring-item");
  assert(expired?.type === "approval.resolved");
  assert.equal(expired.payload.status, "expired");
  assert.equal(expired.payload.decision, undefined);

  assert.equal(
    (
      await first.send({
        type: "approval.respond",
        sessionId: created.sessionId,
        approvalId: expiringId,
        decision: "decline",
      })
    ).error?.code,
    "approval_already_resolved",
  );

  assert.deepEqual(h.agent.serverResponses, [
    { id: 71, result: { decision: "cancel" } },
    { id: 74, result: { decision: "decline" } },
    { id: 72, result: { decision: "decline" } },
    { id: 75, result: { decision: "decline" } },
  ]);
  assert.deepEqual(
    events
      .filter(
        (event) =>
          event.type === "approval.requested" ||
          event.type === "approval.resolved",
      )
      .map((event) =>
        event.type === "approval.requested"
          ? [event.type, event.payload.approvalId, event.itemId]
          : [
              event.type,
              event.payload.approvalId,
              event.payload.status,
              event.payload.decision,
            ],
      ),
    [
      ["approval.requested", cancelledId, "cancelled-item"],
      ["approval.requested", wrongSessionId, "wrong-session-item"],
      ["approval.requested", expiringId, "expiring-item"],
      ["approval.resolved", cancelledId, "cancelled", "cancel"],
      ["approval.requested", reusedItemId, "cancelled-item"],
      ["approval.resolved", reusedItemId, "responded", "decline"],
      ["approval.resolved", wrongSessionId, "responded", "decline"],
      ["approval.requested", wrongTurnId, "wrong-turn-item"],
      ["approval.resolved", wrongTurnId, "responded", "decline"],
      ["approval.resolved", expiringId, "expired", undefined],
    ],
  );

  const replay = await first.send({
    type: "session.replay",
    sessionId: created.sessionId,
    lastSeq: 0,
  });
  assert(replay.events && replay.replayComplete);
  assert(replay.events.every((event) => event.sessionId === created.sessionId));
  assert.deepEqual(
    replay.events,
    events.filter((event) => event.sessionId === created.sessionId),
  );
  await h.close();

  const persisted = database(h.file)
    .approvals.map((row) => ({
      approvalId: row.approval_id,
      sessionId: row.session_id,
      threadId: row.thread_id,
      turnId: row.turn_id,
      itemId: row.item_id,
      status: row.status,
      decision: row.decision,
    }))
    .sort((left, right) =>
      String(left.approvalId).localeCompare(String(right.approvalId)),
    );
  assert.deepEqual(
    persisted,
    [
      {
        approvalId: cancelledId,
        sessionId: created.sessionId,
        threadId: created.threadId,
        turnId: turn.turnId,
        itemId: "cancelled-item",
        status: "cancelled",
        decision: "cancel",
      },
      {
        approvalId: reusedItemId,
        sessionId: created.sessionId,
        threadId: created.threadId,
        turnId: turn.turnId,
        itemId: "cancelled-item",
        status: "responded",
        decision: "decline",
      },
      {
        approvalId: wrongSessionId,
        sessionId: created.sessionId,
        threadId: created.threadId,
        turnId: turn.turnId,
        itemId: "wrong-session-item",
        status: "responded",
        decision: "decline",
      },
      {
        approvalId: wrongTurnId,
        sessionId: created.sessionId,
        threadId: created.threadId,
        turnId: turn.turnId,
        itemId: "wrong-turn-item",
        status: "responded",
        decision: "decline",
      },
      {
        approvalId: expiringId,
        sessionId: created.sessionId,
        threadId: created.threadId,
        turnId: turn.turnId,
        itemId: "expiring-item",
        status: "expired",
        decision: null,
      },
    ].sort((left, right) =>
      String(left.approvalId).localeCompare(String(right.approvalId)),
    ),
  );

  const reopened = await h.launch();
  assert.equal(
    (
      await reopened.send({
        type: "session.open",
        sessionId: created.sessionId,
      })
    ).continuation,
    "resume",
  );
  const recovered = await reopened.send({
    type: "session.replay",
    sessionId: created.sessionId,
    lastSeq: 0,
  });
  assert(recovered.events && recovered.replayComplete);
  assert(
    recovered.events.every((event) => event.sessionId === created.sessionId),
  );
  assert.deepEqual(
    recovered.events,
    events.filter((event) => event.sessionId === created.sessionId),
  );
  const persistedAfterReopen = database(h.file)
    .approvals.map((row) => ({
      approvalId: row.approval_id,
      sessionId: row.session_id,
      threadId: row.thread_id,
      turnId: row.turn_id,
      itemId: row.item_id,
      status: row.status,
      decision: row.decision,
    }))
    .sort((left, right) =>
      String(left.approvalId).localeCompare(String(right.approvalId)),
    );
  assert.deepEqual(persistedAfterReopen, persisted);
});
