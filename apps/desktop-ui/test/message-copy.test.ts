import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  ConversationMessage,
  ConversationTurnTiming,
} from "../src/app/conversation-state.js";
import { MessageActions } from "../src/components/MessageActions.js";
import {
  completedTurnEndedAt,
  finalAssistantMessageIds,
} from "../src/features/conversation/message-copy.js";
import { translate } from "../src/i18n/index.js";

const t = (key: Parameters<typeof translate>[1]) => translate("zh-CN", key);

function message(
  id: string,
  role: ConversationMessage["role"],
  options: Partial<
    Pick<
      ConversationMessage,
      "text" | "streaming" | "replyTurnId" | "incomplete" | "delivery"
    >
  > = {},
): ConversationMessage {
  return {
    id,
    role,
    text: options.text ?? id,
    streaming: options.streaming,
    replyTurnId: options.replyTurnId,
    incomplete: options.incomplete,
    delivery: options.delivery,
  };
}

function timing(
  turnId: string,
  outcome: ConversationTurnTiming["outcome"],
): ConversationTurnTiming {
  return {
    turnId,
    firstSeq: 1,
    startedAt: "2026-12-28T02:00:00.000Z",
    terminalSeq: 4,
    endedAt: "2026-12-28T02:00:12.000Z",
    outcome,
  };
}

test("each completed turn exposes only its last confirmed assistant output", () => {
  const ids = finalAssistantMessageIds(
    [
      message("question-1", "user"),
      message("draft-1", "assistant", { replyTurnId: "turn-1" }),
      message("answer-1", "assistant", { replyTurnId: "turn-1" }),
      message("question-2", "user"),
      message("answer-2", "assistant", { replyTurnId: "turn-2" }),
      message("unscoped", "assistant"),
    ],
    [timing("turn-1", "completed"), timing("turn-2", "completed")],
  );

  assert.deepEqual([...ids], ["answer-1", "answer-2"]);
});

test("partial, empty, failed and interrupted turn outputs cannot be copied", () => {
  const ids = finalAssistantMessageIds(
    [
      message("stopped", "assistant", {
        replyTurnId: "turn-stopped",
        incomplete: "replyStopped",
      }),
      message("failed", "assistant", {
        replyTurnId: "turn-failed",
        delivery: "failed",
      }),
      message("running", "assistant", {
        replyTurnId: "turn-running",
        streaming: true,
      }),
      message("empty", "assistant", { replyTurnId: "turn-empty", text: "" }),
    ],
    [
      timing("turn-stopped", "interrupted"),
      timing("turn-failed", "failed"),
      timing("turn-running", undefined),
      timing("turn-empty", "completed"),
    ],
  );

  assert.equal(ids.size, 0);
});

test("an uncertain last assistant item hides an earlier item from that turn", () => {
  const ids = finalAssistantMessageIds(
    [
      message("earlier", "assistant", { replyTurnId: "turn-1" }),
      message("unconfirmed", "assistant", {
        replyTurnId: "turn-1",
        incomplete: "replyUnconfirmed",
      }),
    ],
    [timing("turn-1", "completed")],
  );

  assert.equal(ids.size, 0);
});

test("only completed assistant turns provide an end timestamp", () => {
  const answer = message("answer", "assistant", { replyTurnId: "turn-1" });
  const endedAt = "2026-12-28T02:00:12.000Z";

  assert.equal(
    completedTurnEndedAt(answer, [timing("turn-1", "completed")]),
    endedAt,
  );
  assert.equal(
    completedTurnEndedAt(answer, [timing("turn-1", "interrupted")]),
    undefined,
  );
  assert.equal(
    completedTurnEndedAt(message("user", "user", { replyTurnId: "turn-1" }), [
      timing("turn-1", "completed"),
    ]),
    undefined,
  );
});

test("message actions keep edit without adding a copy button", () => {
  const html = renderToStaticMarkup(
    createElement(MessageActions, {
      t,
      text: "user text",
      onEdit: () => undefined,
      copyable: false,
    }),
  );

  assert.match(html, /在输入框中编辑/);
  assert.doesNotMatch(html, /复制消息/);
});

test("message actions render one copy button for the final assistant output", () => {
  const html = renderToStaticMarkup(
    createElement(MessageActions, {
      t,
      text: "final answer",
      copyable: true,
    }),
  );

  assert.match(html, /复制消息/);
});
