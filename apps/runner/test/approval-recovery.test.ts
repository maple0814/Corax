import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import {
  SqliteStore,
  workspaceDatabasePath,
} from "../src/persistence/sqlite-store.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";

test("approval sent before a failed terminal write recovers once as unknown, never as expired or accepted", async () => {
  const fixture = await openFixture((store) => {
    const append = store.appendEvent.bind(store);
    store.appendEvent = (event, projection) => {
      if (event.type === "approval.resolved")
        throw new Error("injected write failure");
      append(event, projection);
    };
  });
  try {
    const { sessionId, threadId } = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(sessionId && threadId);
    const { turnId } = await sendCommand(fixture, "send", {
      type: "turn.send",
      sessionId,
      text: "ask",
    });
    const requested = waitForMessage(
      fixture.socket,
      (frame) => (frame.event as CoraxEvent)?.type === "approval.requested",
    );
    fixture.codex.emitServerRequest({
      id: 18,
      method: "item/fileChange/requestApproval",
      params: {
        threadId,
        turnId,
        itemId: "file",
        startedAtMs: Date.now(),
        grantRoot: null,
      },
    });
    const { approvalId } = ((await requested).event as CoraxEvent).payload;
    assert.ok(typeof approvalId === "string");
    const command = {
      type: "approval.respond",
      sessionId,
      approvalId,
      decision: "decline",
    } as const;
    const result = await sendCommand(fixture, "decline", command);
    assert.equal(result.ok, false);
    assert.equal(
      (await sendCommand(fixture, "retry", command)).error?.code,
      "runner_draining",
    );
    await assert.rejects(fixture.stopRunner(), /persistence_shutdown_failed/);
    const db = new SqliteStore(
      workspaceDatabasePath(fixture.projectRoot, fixture.workspace),
    );
    try {
      assert.equal(db.claimRunnerProcess("dev-test-recovery", process.pid), 1);
      assert.equal(db.recoverInterrupted(), 0);
      const resolved = db
        .listEvents(sessionId, 0)
        .events.filter((event) => event.type === "approval.resolved");
      assert.equal(resolved.length, 1);
      assert.equal(resolved[0].payload.approvalId, approvalId);
      assert.equal(resolved[0].payload.status, "unknown");
      assert.equal(resolved[0].payload.decision, undefined);
      assert.deepEqual(fixture.codex.serverResponses, [
        { id: 18, result: { decision: "decline" } },
      ]);
    } finally {
      db.close();
    }
  } finally {
    fixture.socket.close();
    await fixture.stopRunner().catch(() => undefined);
    rmSync(fixture.projectRoot, { recursive: true, force: true });
  }
});
