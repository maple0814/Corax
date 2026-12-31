import test from "node:test";
import assert from "node:assert/strict";
import type { AgentProfile } from "@corax/protocol";
import {
  initialConversationState,
  type ConversationUiState,
  type ConversationApproval,
} from "../src/app/conversation-state.js";
import { liveItems } from "../src/features/inbox/items.js";

test("inbox only counts actionable native decisions; a replay, uncertain receipt, expired request or old turn never becomes pending", () => {
  const now = Date.now();
  const profile: AgentProfile = {
    version: 1,
    runtime: "codex",
    instanceId: "codex:fixture",
    runtimeVersion: "0.177.4",
    capabilities: ["approvals"],
  };
  const approval: ConversationApproval = {
    approvalId: "approval-1",
    turnId: "current",
    itemId: "tool",
    kind: "command",
    status: "requested",
    responseState: "idle",
    canAccept: true,
    occurredAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 60000).toISOString(),
  };
  const c: ConversationUiState = {
    ...initialConversationState,
    sessionId: "group",
    threadId: "logical",
    turnId: "current",
    turnStatus: "running",
    approvals: [
      approval,
      { ...approval, approvalId: "past", turnId: "other" },
      { ...approval, approvalId: "uncertain", responseState: "unknown" },
      {
        ...approval,
        approvalId: "expired",
        expiresAt: new Date(now).toISOString(),
      },
    ],
    userInputs: [
      {
        turnId: "current",
        itemId: "choice",
        inputId: "input-1",
        status: "pending",
        questions: [
          {
            id: "q",
            header: "Select",
            question: "A or B",
            isOther: true,
            options: [],
          },
        ],
      },
    ],
  };
  assert.deepEqual(
    liveItems(c, true, profile, now).map((i) => i.ref),
    ["input-1", "approval-1"],
  );
  assert.deepEqual(
    liveItems(c, true, profile, now + 60000).map((i) => i.ref),
    ["input-1"],
  );
  assert.deepEqual(
    liveItems(c, true, undefined, now).map((i) => i.ref),
    ["input-1"],
  );
  assert.deepEqual(liveItems(c, false, profile), []);
  assert.deepEqual(
    liveItems({ ...c, historyReadOnly: true }, true, profile),
    [],
  );
  assert.deepEqual(
    liveItems({ ...c, turnStatus: "completed" }, true, profile),
    [],
  );
  assert.deepEqual(
    liveItems({ ...c, settledTurnIds: ["current"] }, true, profile),
    [],
  );
  assert.deepEqual(
    liveItems(
      {
        ...c,
        approvals: [{ ...approval, status: "responded" }],
        userInputs: [{ ...c.userInputs[0], status: "answered" }],
      },
      true,
      profile,
    ),
    [],
  );
});
