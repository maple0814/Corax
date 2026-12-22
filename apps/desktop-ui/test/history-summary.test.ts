import assert from "node:assert/strict";
import test from "node:test";
import { initialConversationState } from "../src/app/conversation-state.js";
import { historySummary } from "../src/app/history-summary.js";

test("history export is an allowlist of counts and outcomes, never a transcript", () => {
  const privateText = "test-private-content";
  const value = historySummary({
    ...initialConversationState,
    sessionId: privateText,
    threadId: privateText,
    turnId: privateText,
    historyReadOnly: true,
    lastSequence: 18,
    turnStatus: "completed",
    messages: [
      { role: "user", id: privateText, text: privateText },
      { role: "assistant", id: privateText, text: "Bearer " + privateText },
    ],
    approvals: [
      {
        approvalId: privateText,
        kind: "command",
        status: "responded",
        canAccept: true,
        occurredAt: privateText,
        expiresAt: privateText,
        decision: "decline",
        cwd: "/Users/example",
        command: "printf private",
        reason: privateText,
        responseState: "idle",
      },
    ],
    runs: [{ sequence: 18, status: "completed", occurredAt: privateText }],
  });
  assert.doesNotMatch(value, /test-private-content|Bearer|printf|Users/);
  assert.deepEqual(JSON.parse(value), {
    schemaVersion: 1,
    readOnly: true,
    status: "completed",
    throughSequence: 18,
    messages: { user: 1, assistant: 1 },
    recentRuns: [{ sequence: 18, status: "completed" }],
    recentApprovals: [
      { kind: "command", status: "responded", decision: "decline" },
    ],
  });
});
