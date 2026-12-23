import assert from "node:assert/strict";
import test from "node:test";
import WebSocket from "ws";
import { isCoraxCommandResultEnvelope, type CoraxEvent } from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
  type Fixture,
} from "./fixtures/runner-server.js";

async function observer({ port, token }: Fixture) {
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/ws`,
    ["corax.v1", `corax.auth.${token}`],
    { headers: { origin: "http://127.0.0.1:4173" } },
  );
  await waitForMessage(socket, (message) => message.kind === "ready");
  return socket;
}

test(
  "slow observer disconnects with 1013 and can recover the same approval and terminal result as the active client",
  { timeout: 15000 },
  async () => {
    const fixture = await openFixture();
    let slow: WebSocket | undefined;
    let resumed: WebSocket | undefined;
    try {
      const { sessionId, threadId } = await sendCommand(fixture, "create", {
        type: "session.create",
      });
      assert.ok(sessionId && threadId);
      const { turnId } = await sendCommand(fixture, "turn", {
        type: "turn.send",
        sessionId,
        text: "read",
      });
      assert.ok(turnId);
      slow = await observer(fixture);
      const closed = new Promise<number>((resolve) =>
        slow!.once("close", resolve),
      );
      slow.pause();
      const tail: CoraxEvent[] = [];
      let cursor = 0;
      fixture.socket.on("message", (bytes) => {
        const frame = JSON.parse(bytes.toString());
        if (frame.kind !== "event") return;
        if (frame.event.type === "message.delta") cursor = frame.event.seq;
        else tail.push(frame.event);
      });
      const delta = "x".repeat(15999) + " ";
      for (let batch = 0; batch < 32; batch++) {
        for (let i = 0; i < 16; i++)
          fixture.codex.emitNotification("item/agentMessage/delta", {
            threadId,
            turnId,
            itemId: "assistant",
            delta,
          });
        // Drain the healthy client after every 250 KiB, leaving only the observer stalled.
        assert.ok(
          (
            await sendCommand(fixture, `drain-${batch}`, {
              type: "session.status",
              sessionId,
            })
          ).ok,
        );
      }
      const itemId = "permission";
      fixture.codex.emitServerRequest({
        id: 5,
        method: "item/fileChange/requestApproval",
        params: { threadId, turnId, itemId, startedAtMs: Date.now() },
      });
      await sendCommand(fixture, "sync", { type: "session.status", sessionId });
      const approvalId = tail[0]?.payload.approvalId;
      assert.ok(typeof approvalId === "string");
      assert.ok(
        (
          await sendCommand(fixture, "decline", {
            type: "approval.respond",
            sessionId,
            approvalId,
            decision: "decline",
          })
        ).ok,
      );
      fixture.codex.emitNotification("turn/completed", {
        threadId,
        turn: { id: turnId, status: "completed" },
      });
      slow.resume();
      assert.equal(await closed, 1013);
      resumed = await observer(fixture);
      const replay = await sendCommand(
        { ...fixture, socket: resumed },
        "replay",
        { type: "session.replay", sessionId, lastSeq: cursor },
      );
      assert.ok(isCoraxCommandResultEnvelope(replay) && replay.events);
      assert.deepEqual(
        tail.map((e) => e.type),
        ["approval.requested", "approval.resolved", "turn.completed"],
      );
      assert.deepEqual(replay.events, tail);
      assert.equal(fixture.codex.serverResponses.length, 1);
    } finally {
      slow?.terminate();
      resumed?.close();
      await fixture.close();
    }
  },
);
