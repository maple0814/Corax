import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { MAX_REPLAY_BYTES, type CoraxEvent } from "@corax/protocol";
import { SqliteStore } from "../src/persistence/sqlite-store.js";

function idleSession(
  workspace: string,
  id = "session-1",
  threadId = "thread-1",
) {
  const now = new Date().toISOString();
  return {
    id,
    threadId,
    workspace,
    status: "idle" as const,
    createdAt: now,
    updatedAt: now,
    contextSnapshot: { workspace },
  };
}

function event(
  sessionId: string,
  seq: number,
  threadId = "thread-1",
  type: CoraxEvent["type"] = "message.delta",
  payload: Record<string, unknown> = { delta: `message-${seq}` },
  turnId: string | undefined = "turn-1",
): CoraxEvent {
  return {
    version: 1,
    eventId: `event-${seq}`,
    seq,
    type,
    sessionId,
    threadId,
    turnId,
    ...(type === "approval.requested" ? { itemId: "item-1" } : {}),
    occurredAt: new Date().toISOString(),
    payload,
  };
}

test("SQLite persistence uses migrations, WAL-compatible history, and idempotent event append", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-persistence-test-"));
  const path = join(root, "data", "history.sqlite");
  try {
    const store = new SqliteStore(path);
    const session = idleSession(root);
    store.saveSession(session);
    store.saveTurn({
      sessionId: "session-1",
      threadId: "thread-1",
      turnId: "turn-1",
      status: "running",
      startedAt: session.createdAt,
    });
    store.appendEvent(event("session-1", 1));
    store.appendEvent(event("session-1", 1));
    assert.throws(
      () => store.appendEvent(event("session-1", 3)),
      /persistence_event_sequence_gap/,
    );
    assert.equal(store.latestSequence(), 1);
    assert.deepEqual(
      store.listEvents("session-1", 0).events.map((item) => item.eventId),
      ["event-1"],
    );
    store.close();

    assert.equal(existsSync(path), true);
    const receiptPath = join(root, "data", "asset-manifest.json");
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as {
      owner: string;
      assets: Array<{ assetType: string; status: string }>;
    };
    assert.equal(receipt.owner, "user_data");
    assert.deepEqual(
      receipt.assets.map(({ assetType, status }) => [assetType, status]),
      [
        ["sqlite_database", "created"],
        ["sqlite_wal", "created"],
        ["sqlite_shm", "created"],
      ],
    );
    if (process.platform !== "win32") {
      assert.equal(statSync(path).mode & 0o777, 0o600);
      assert.equal(statSync(join(root, "data")).mode & 0o777, 0o700);
    }
    const reopened = new SqliteStore(path);
    assert.equal(reopened.latestSequence(), 1);
    assert.equal(reopened.listSessions(root)[0]?.id, "session-1");
    assert.equal(reopened.listEvents("session-1", 1).events.length, 0);
    reopened.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a durable user message moves a session to the front before turn/start", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-message-order-test-"));
  const store = new SqliteStore(join(root, "data", "history.sqlite"));
  try {
    store.saveSession({
      ...idleSession(root, "message-order", "message-thread"),
      createdAt: "2026-12-26T01:00:00.000Z",
      updatedAt: "2026-12-26T01:00:00.000Z",
    });
    store.appendEvent({
      version: 1,
      eventId: "message-order-event",
      seq: 1,
      type: "message.created",
      sessionId: "message-order",
      threadId: "message-thread",
      occurredAt: "2026-12-26T01:01:00.000Z",
      payload: { messageId: "message-1", role: "user", text: "send now" },
    });
    const row = store
      .listSessions(root)
      .find((item) => item.id === "message-order");
    assert.equal(row?.updatedAt, "2026-12-26T01:01:00.000Z");
    assert.equal(row?.status, "idle");
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

for (const sending of [false, true])
  test(`startup interrupts a turn and recovers ${sending ? "unconfirmed" : "pending"} approvals`, () => {
    const root = mkdtempSync(join(tmpdir(), "corax-recovery-test-"));
    const path = join(root, "history.sqlite");
    try {
      const store = new SqliteStore(path);
      const now = new Date().toISOString();
      store.saveSession({
        id: "session-running",
        threadId: "thread-running",
        workspace: root,
        status: "running",
        createdAt: now,
        updatedAt: now,
        contextSnapshot: { workspace: root },
      });
      store.saveTurn({
        sessionId: "session-running",
        threadId: "thread-running",
        turnId: "turn-1",
        status: "running",
        startedAt: now,
      });
      store.appendEvent(
        event(
          "session-running",
          1,
          "thread-running",
          "message.created",
          { messageId: "message-1", role: "user", text: "Run a task" },
          undefined,
        ),
      );
      store.appendEvent(
        event("session-running", 2, "thread-running", "turn.started", {
          status: "running",
        }),
      );
      store.appendEvent(
        event("session-running", 3, "thread-running", "message.delta", {
          delta: "Partial response",
        }),
      );
      const approvalPayload = {
        approvalId: "approval-1",
        kind: "command",
        status: "requested",
        canAccept: false,
        occurredAt: now,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        command: "npm test",
      };
      store.appendEvent(
        event(
          "session-running",
          4,
          "thread-running",
          "approval.requested",
          approvalPayload,
        ),
        {
          approval: {
            approvalId: "approval-1",
            sessionId: "session-running",
            threadId: "thread-running",
            turnId: "turn-1",
            itemId: "item-1",
            status: "requested",
            occurredAt: now,
            expiresAt: approvalPayload.expiresAt,
          },
        },
      );
      if (sending) {
        const binding = {
          approvalId: "approval-1",
          sessionId: "session-running",
          threadId: "thread-running",
          turnId: "turn-1",
          itemId: "item-1",
        };
        assert.throws(
          () => store.beginApprovalResponse({ ...binding, turnId: "wrong" }),
          /approval_intent_rejected/,
        );
        store.beginApprovalResponse(binding);
        assert.throws(
          () => store.beginApprovalResponse(binding),
          /approval_intent_rejected/,
        );
      }
      store.close();

      const restarted = new SqliteStore(path);
      assert.equal(restarted.claimRunnerProcess("runner-new", process.pid), 1);
      assert.equal(restarted.listSessions(root)[0]?.status, "interrupted");
      const replay = restarted.listEvents("session-running", 0).events;
      assert.deepEqual(
        replay.map((item) => item.type),
        [
          "message.created",
          "turn.started",
          "message.delta",
          "approval.requested",
          "session.status",
          "approval.resolved",
        ],
      );
      assert.equal(replay[5]?.payload.status, sending ? "unknown" : "expired");
      assert.equal(replay[5]?.payload.decision, undefined);
      assert.equal(restarted.latestSequence(), 6);
      const inspect = new DatabaseSync(path);
      const snapshot = inspect
        .prepare(
          "SELECT last_seq, state_json FROM snapshot WHERE conversation_id = ?",
        )
        .get("session-running");
      assert.equal(snapshot?.last_seq, 6);
      assert.match(String(snapshot?.state_json), /"status":"interrupted"/);
      inspect.close();
      restarted.recordRunnerProcess("runner-new", process.pid, {}, "exited");
      restarted.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

test("event replay is bounded and exposes an exact continuation sequence", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-replay-page-test-"));
  const path = join(root, "history.sqlite");
  try {
    const store = new SqliteStore(path);
    const session = idleSession(root, "session-pages", "thread-pages");
    store.saveSession(session);
    store.saveTurn({
      sessionId: "session-pages",
      threadId: "thread-pages",
      turnId: "turn-1",
      status: "running",
      startedAt: session.createdAt,
    });
    for (let seq = 1; seq <= 260; seq += 1)
      store.appendEvent(event("session-pages", seq, "thread-pages"));

    const first = store.listEvents("session-pages", 0);
    assert.equal(first.events.length, 256);
    assert.equal(first.hasMore, true);
    const second = store.listEvents("session-pages", first.events.at(-1)!.seq);
    assert.equal(second.events.length, 4);
    assert.equal(second.hasMore, false);
    store.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("UTF-8 byte budget splits replay before the event count limit without losing a delta", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-replay-utf8-"));
  const store = new SqliteStore(join(root, "history.sqlite"));
  try {
    const session = idleSession(root);
    store.saveSession(session);
    store.saveTurn({
      sessionId: session.id,
      threadId: session.threadId,
      turnId: "turn-1",
      status: "running",
      startedAt: session.createdAt,
    });
    const source = Array.from({ length: 95 }, (_, i) =>
      event(session.id, i + 1, session.threadId, "message.delta", {
        delta: `${i + 1}：${"中".repeat(4000)}。`,
      }),
    );
    for (const item of source) store.appendEvent(item);
    const bytes = (events: CoraxEvent[]) =>
      Buffer.byteLength(JSON.stringify(events));
    assert.equal(MAX_REPLAY_BYTES, 512 * 1024);
    let cursor = 0;
    let pages = 0;
    while (cursor < source.length) {
      const result = store.listEvents(session.id, cursor);
      assert.deepEqual(store.listEvents(session.id, cursor), result);
      const { events, hasMore } = result;
      assert.ok(events.length && bytes(events) <= MAX_REPLAY_BYTES);
      for (const row of events) {
        assert.equal(row.previousSessionSeq, cursor);
        assert.equal(row.seq, cursor + 1);
        assert.equal(row.eventId, source[cursor]!.eventId);
        assert.deepEqual(row.payload, source[cursor]!.payload);
        cursor = row.seq;
      }
      assert.equal(hasMore, cursor < source.length);
      if (hasMore) {
        const next = { ...source[cursor]!, previousSessionSeq: cursor };
        assert.ok(bytes([...events, next]) > MAX_REPLAY_BYTES);
      }
      pages++;
    }
    assert.equal(pages, 3);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("replay refuses missing global sequence numbers and mismatched workspace identities", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-history-gap-"));
  const path = join(root, "history.sqlite");
  const store = new SqliteStore(path);
  const db = new DatabaseSync(path);
  try {
    store.saveSession(idleSession(root));
    for (const seq of [1, 2, 3])
      store.appendEvent({
        ...event("session-1", seq, "thread-1", "session.status", {
          status: "idle",
        }),
        turnId: undefined,
      });
    assert.throws(
      () => store.listEvents("session-1", 4),
      /event_replay_incomplete/,
    );
    db.exec("DELETE FROM event WHERE seq = 2");
    assert.throws(
      () => store.listEvents("session-1", 0),
      /event_replay_incomplete/,
    );
    db.exec("UPDATE thread SET workspace_identity = 'different'");
    assert.deepEqual(store.listSessions(root), []);
  } finally {
    db.close();
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
