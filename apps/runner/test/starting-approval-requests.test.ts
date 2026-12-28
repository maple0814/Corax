import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import test from "node:test";
import { createContextSnapshot } from "../src/context/context-snapshot.js";
import { StartingApprovalRequests } from "../src/server/starting-approval-requests.js";
import type { Session } from "../src/server/session-state.js";
import type { CodexServerRequest } from "../src/codex/app-server.js";
import { FakeCodex } from "./fixtures/runner-server.js";

function session(): Session {
  return {
    id: "session",
    threadId: "thread",
    status: "starting",
    workspace: tmpdir(),
    contextSnapshot: createContextSnapshot({
      workspace: tmpdir(),
      sessionId: "session",
      threadId: "thread",
    }),
  };
}

function approval(turnId: string): CodexServerRequest {
  return {
    id: 42,
    method: "item/fileChange/requestApproval",
    params: {
      threadId: "thread",
      turnId,
      itemId: "item",
      startedAtMs: 1,
    },
  };
}

test("a deferred approval is rejected when the confirmed start belongs to another turn", () => {
  const codex = new FakeCodex();
  const delivered: CodexServerRequest[] = [];
  const pending = new StartingApprovalRequests(codex, (_session, request) => {
    delivered.push(request);
  });

  pending.defer("session", approval("old-turn"));
  pending.confirm(session(), "confirmed-turn");

  assert.deepEqual(delivered, []);
  assert.deepEqual(
    codex.serverRejections.map(({ id, code }) => [id, code]),
    [[42, -32602]],
  );
});
