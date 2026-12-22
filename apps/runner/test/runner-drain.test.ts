import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import { CodexRpcError } from "../src/codex/app-server.js";
import {
  SqliteStore,
  workspaceDatabasePath,
} from "../src/persistence/sqlite-store.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";

for (const outcome of ["accepted", "rejected"] as const) {
  test(`shutdown settles a turn ${outcome} while draining without inventing a crash`, async () => {
    const fixture = await openFixture();
    let release!: () => void;
    const rpc = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const { sessionId } = await sendCommand(fixture, "create", {
        type: "session.create",
      });
      assert.ok(sessionId);
      fixture.codex.turnStartGate = rpc.then(() => {
        if (outcome === "rejected")
          throw new CodexRpcError("turn/start", -1, "rejected");
      });
      const interrupted: string[] = [];
      fixture.codex.interruptTurn = async (
        threadId: string,
        turnId: string,
      ) => {
        interrupted.push(turnId);
        fixture.codex.emitNotification("turn/completed", {
          threadId,
          turnId,
          status: "interrupted",
        });
      };
      const starting = waitForMessage(
        fixture.socket,
        (frame) => (frame.event as CoraxEvent)?.type === "turn.starting",
      );
      const result = sendCommand(fixture, "send", {
        type: "turn.send",
        sessionId,
        text: "go",
      });
      await starting;
      const closing = fixture.stopRunner();
      const blocked = await sendCommand(fixture, "new", {
        type: "session.create",
      });
      assert.equal(blocked.error?.code, "runner_draining");
      release();
      const [reply] = await Promise.all([result, closing]);
      assert.deepEqual(interrupted, outcome === "accepted" ? ["turn-1"] : []);
      if (outcome === "rejected")
        assert.equal(reply.error?.code, "turn_rejected");
      else assert.equal(reply.turnId, "turn-1");
      assert.equal(fixture.codex.threadStarts, 1);
      const db = new SqliteStore(
        workspaceDatabasePath(fixture.projectRoot, fixture.workspace),
      );
      try {
        assert.equal(db.claimRunnerProcess("dev-test-drain", process.pid), 0);
        const last = db.listEvents(sessionId, 0).events.at(-1);
        assert.equal(
          last?.payload.status,
          outcome === "accepted" ? "interrupted" : "idle",
        );
      } finally {
        db.close();
      }
    } finally {
      release();
      await fixture.close();
    }
  });
}
