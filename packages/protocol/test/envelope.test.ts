import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeCoraxRequestEnvelope,
  isCoraxCommand,
  isCoraxEvent,
  MAX_COMMAND_TEXT_BYTES,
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
