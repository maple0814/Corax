import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeCoraxRequestEnvelope,
  isCoraxCommand,
  isCoraxEvent,
  isCoraxCommandResultEnvelope,
  MAX_COMMAND_TEXT_BYTES,
  isModelCatalog,
} from "../src/index.js";

test("accepts the supported command shapes and rejects malformed identifiers", () => {
  assert.equal(isCoraxCommand({ type: "session.create" }), true);
  assert.equal(
    isCoraxCommand({
      type: "turn.send",
      sessionId: "session-1",
      text: "inspect the workspace",
    }),
    true,
  );
  assert.equal(
    isCoraxCommand({ type: "turn.send", sessionId: " ", text: "hello" }),
    false,
  );
  assert.equal(
    isCoraxCommand({ type: "turn.send", sessionId: "session-1", text: " \n " }),
    false,
  );
  assert.equal(
    isCoraxCommand({ type: "session.create", unexpected: true }),
    false,
  );
  assert.equal(
    isCoraxCommand({ type: "workspace.status", unexpected: true }),
    false,
  );
});

test("limits commands by UTF-8 byte size", () => {
  const accepted = "界".repeat(Math.floor(MAX_COMMAND_TEXT_BYTES / 3));
  const rejected = `${accepted}界`;

  assert.equal(
    isCoraxCommand({
      type: "turn.send",
      sessionId: "session-1",
      text: accepted,
    }),
    true,
  );
  assert.equal(
    isCoraxCommand({
      type: "turn.send",
      sessionId: "session-1",
      text: rejected,
    }),
    false,
  );
});

test("requires a stable request id before accepting a command", () => {
  assert.deepEqual(
    decodeCoraxRequestEnvelope({
      version: 1,
      requestId: "req-1",
      command: { type: "session.create" },
    }),
    {
      version: 1,
      requestId: "req-1",
      command: { type: "session.create" },
    },
  );
  assert.equal(
    decodeCoraxRequestEnvelope({ command: { type: "session.create" } }),
    undefined,
  );
  assert.equal(
    decodeCoraxRequestEnvelope({
      version: 1,
      requestId: "",
      command: { type: "session.create" },
    }),
    undefined,
  );
});

test("bounds session history and replay commands", () => {
  assert.equal(isCoraxCommand({ type: "session.list" }), true);
  assert.equal(
    isCoraxCommand({ type: "session.open", sessionId: "session-1" }),
    true,
  );
  assert.equal(
    isCoraxCommand({
      type: "session.replay",
      sessionId: "session-1",
      lastSeq: 0,
    }),
    true,
  );
  assert.equal(
    isCoraxCommand({
      type: "session.replay",
      sessionId: "session-1",
      lastSeq: -1,
    }),
    false,
  );
  assert.equal(
    isCoraxCommand({
      type: "session.replay",
      sessionId: "session-1",
      lastSeq: 1.5,
    }),
    false,
  );
});

test("validates event replay result scope and cursor consistency", () => {
  const replayEvent = {
    version: 1,
    eventId: "event-1",
    seq: 4,
    type: "turn.completed",
    sessionId: "session-1",
    threadId: "thread-1",
    occurredAt: "2026-12-21T00:00:00.000Z",
    payload: {},
  };
  const base = {
    version: 1,
    kind: "result",
    requestId: "request-1",
    ok: true,
    sessionId: "session-1",
    events: [replayEvent],
    replayComplete: true,
    nextSeq: 4,
  };
  assert.equal(isCoraxCommandResultEnvelope(base), true);
  assert.equal(
    isCoraxCommandResultEnvelope({ ...base, sessionId: "session-2" }),
    false,
  );
  assert.equal(isCoraxCommandResultEnvelope({ ...base, nextSeq: 5 }), false);
  assert.equal(isCoraxCommandResultEnvelope({ ...base, ok: false }), false);
});

test("accepts only versioned Corax events with bounded identifiers and sequence", () => {
  const event = {
    version: 1,
    eventId: "event-1",
    seq: 1,
    type: "turn.completed",
    sessionId: "session-1",
    occurredAt: "2026-12-21T00:00:00.000Z",
    payload: {},
  };

  assert.equal(isCoraxEvent(event), true);
  assert.equal(isCoraxEvent({ ...event, version: 2 }), false);
  assert.equal(isCoraxEvent({ ...event, seq: 0 }), false);
  assert.equal(isCoraxEvent({ ...event, payload: [] }), false);
});

test("validates persisted user messages and read-only session restore results", () => {
  assert.equal(
    isCoraxEvent({
      version: 1,
      eventId: "event-message",
      seq: 1,
      type: "message.created",
      sessionId: "session-1",
      threadId: "thread-1",
      occurredAt: "2026-12-21T00:00:00.000Z",
      payload: {
        messageId: "message-1",
        role: "user",
        text: "Inspect this project",
      },
    }),
    true,
  );
  assert.equal(
    isCoraxEvent({
      version: 1,
      eventId: "event-message",
      seq: 1,
      type: "message.created",
      sessionId: "session-1",
      occurredAt: "2026-12-21T00:00:00.000Z",
      payload: { messageId: "message-1", role: "assistant", text: "x" },
    }),
    false,
  );
  assert.equal(
    isCoraxCommandResultEnvelope({
      version: 1,
      kind: "result",
      requestId: "request-1",
      ok: true,
      sessionId: "session-1",
      threadId: "thread-1",
      readOnly: true,
    }),
    true,
  );
});

test("bounds model selection and keeps it inside the turn command", () => {
  const catalog = [
    {
      id: "gpt-5-codex",
      name: "GPT-5 Codex",
      efforts: ["medium", "high"],
      defaultEffort: "medium",
      isDefault: true,
    },
  ] as const;
  assert.equal(isModelCatalog(catalog), true);
  assert.equal(
    isCoraxCommand({
      type: "turn.send",
      sessionId: "session-1",
      text: "hello",
      selection: { id: "gpt-5-codex", effort: "high" },
    }),
    true,
  );
  assert.equal(
    isCoraxCommand({
      type: "turn.send",
      sessionId: "session-1",
      text: "hello",
      selection: { id: "gpt-5-codex", effort: "unsafe" },
    }),
    false,
  );
});

test("accepts only bounded approval response commands and approval events", () => {
  assert.equal(
    isCoraxCommand({
      type: "approval.respond",
      sessionId: "session-1",
      approvalId: "approval-1",
      decision: "decline",
    }),
    true,
  );
  assert.equal(
    isCoraxCommand({
      type: "approval.respond",
      sessionId: "session-1",
      approvalId: "approval-1",
      decision: "acceptForSession",
    }),
    false,
  );
  assert.equal(
    isCoraxCommand({
      type: "approval.respond",
      sessionId: "session-1",
      approvalId: "approval-1",
      decision: "accept",
      extra: true,
    }),
    false,
  );
  const event = {
    version: 1,
    eventId: "event-approval",
    seq: 1,
    type: "approval.requested",
    sessionId: "session-1",
    threadId: "thread-1",
    turnId: "turn-1",
    itemId: "item-1",
    occurredAt: "2026-12-22T00:00:00.000Z",
    payload: {
      approvalId: "approval-1",
      kind: "command",
      status: "requested",
      canAccept: true,
      occurredAt: "2026-12-22T00:00:00.000Z",
      expiresAt: "2026-12-22T00:05:00.000Z",
      command: "printf safe",
      cwd: "/workspace",
    },
  };
  assert.equal(isCoraxEvent(event), true);
  assert.equal(
    isCoraxEvent({
      ...event,
      payload: { ...event.payload, command: "x".repeat(9_000) },
    }),
    false,
  );
  assert.equal(
    isCoraxEvent({
      ...event,
      type: "approval.resolved",
      payload: { ...event.payload, status: "responded", decision: "accept" },
    }),
    true,
  );
});
