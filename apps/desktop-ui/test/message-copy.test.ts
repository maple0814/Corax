import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageActions } from "../src/components/MessageActions.js";
import { answerSummaries } from "../src/features/conversation/answer-summary.js";
import { translate } from "../src/i18n/index.js";

const t = (key: Parameters<typeof translate>[1]) => translate("zh-CN", key);

test("a partial or unconfirmed tail never promotes earlier output to a copyable answer", () => {
  const reply = {
    id: "draft",
    role: "assistant" as const,
    text: "first",
    replyTurnId: "turn",
  };
  for (const tail of [
    { streaming: true },
    { incomplete: "replyUnconfirmed" as const },
  ]) {
    const result = answerSummaries({
      messages: [reply, { ...reply, id: "last", ...tail }],
      turnUsages: [],
      turnTimings: [
        {
          turnId: "turn",
          firstSeq: 1,
          startedAt: "2026-12-28T02:00:00.000Z",
          outcome: "completed",
        },
      ],
    });
    assert.equal(result.summaries.size, 0);
  }
});

test("history fragments and local sends with identical ids copy only their own source", () => {
  const { summaries } = answerSummaries({
    messages: [
      { id: "x", role: "user", text: "my question" },
      { id: "x", role: "assistant", text: "previous", imported: true },
      { id: "x", role: "assistant", text: "unknown", replyTurnId: "missing" },
    ],
    turnUsages: [],
    turnTimings: [],
  });
  assert.equal(summaries.get("user:x")?.text, "my question");
  assert.equal(summaries.get("history:x")?.text, "previous");
  assert(!summaries.has("assistant:x"));
});

test("message actions expose distinct edit and copy actions on user messages", () => {
  const html = renderToStaticMarkup(
    createElement(MessageActions, {
      t,
      text: "user text",
      onEdit: () => undefined,
      copyable: true,
    }),
  );

  assert.match(html, /在输入框中编辑/);
  assert.match(html, /复制消息/);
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
