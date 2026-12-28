import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConversationMessage } from "../src/app/conversation-state.js";
import { MessageActions } from "../src/components/MessageActions.js";
import { finalAssistantMessageId } from "../src/features/conversation/message-copy.js";
import { translate } from "../src/i18n/index.js";

const t = (key: Parameters<typeof translate>[1]) => translate("zh-CN", key);

function message(
  id: string,
  role: ConversationMessage["role"],
  options: Partial<Pick<ConversationMessage, "text" | "streaming">> = {},
): ConversationMessage {
  return { id, role, text: options.text ?? id, streaming: options.streaming };
}

test("only the final assistant message is eligible for message copy", () => {
  assert.equal(
    finalAssistantMessageId([
      message("question", "user"),
      message("fragment", "assistant"),
      message("answer", "assistant"),
    ]),
    "answer",
  );
  assert.equal(
    finalAssistantMessageId([
      message("answer", "assistant"),
      message("next-question", "user"),
    ]),
    "answer",
  );
});

test("a running or empty final assistant message hides the previous copy action", () => {
  assert.equal(
    finalAssistantMessageId([
      message("answer", "assistant"),
      message("running", "assistant", { streaming: true }),
    ]),
    undefined,
  );
  assert.equal(
    finalAssistantMessageId([
      message("answer", "assistant"),
      message("empty", "assistant", { text: "" }),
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
