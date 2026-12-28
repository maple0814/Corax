import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageContent } from "../src/components/MessageContent.js";
import { translate } from "../src/i18n/index.js";

function render(
  text: string,
  markdown = true,
  query = "",
  streaming = false,
  renderDiagrams = true,
) {
  return renderToStaticMarkup(
    createElement(MessageContent, {
      text,
      markdown,
      query,
      streaming,
      renderDiagrams,
      t: (key) => translate("en-US", key),
    }),
  );
}

test("renders assistant Markdown blocks, inline marks and GitHub-flavored syntax", () => {
  const html = render(
    [
      "## 可读答复",
      "",
      "这是 **重点**、*强调* 和 `inline()`。",
      "",
      "- 第一项",
      "- 第二项",
      "",
      "> 引用内容",
      "",
      "| 名称 | 状态 |",
      "| --- | --- |",
      "| 工作 | ~~旧~~ 新 |",
      "",
      "```ts",
      "const answer = true;",
      "```",
    ].join("\n"),
  );

  assert.match(html, /<h2>可读答复<\/h2>/);
  assert.match(html, /<strong>重点<\/strong>/);
  assert.match(html, /<em>强调<\/em>/);
  assert.match(html, /<code>inline\(\)<\/code>/);
  assert.match(html, /<ul>[\s\S]*<li>第一项<\/li>[\s\S]*<\/ul>/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /<table>/);
  assert.match(html, /<del>旧<\/del>/);
  assert.match(
    html,
    /<pre><code class="language-ts">const answer = true;\n<\/code><\/pre>/,
  );
});

test("keeps Markdown as plain text for user messages and search highlighting", () => {
  assert.equal(render("**用户文本**", false), "**用户文本**");
  const searched = render("## 标题中的重点", true, "重点");
  assert.match(searched, /## 标题中的<mark>重点<\/mark>/);
  assert.doesNotMatch(searched, /<h2>/);
});

test("does not render raw agent HTML or unsafe link protocols", () => {
  const html = render(
    '<img src="https://example.invalid/image.png" onerror="run()"> [链接](javascript:run())',
  );
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img\b|href="javascript:/i);
});

test("recognizes Mermaid fences and keeps their source visible before rendering", () => {
  const source = [
    "```mermaid",
    "flowchart TD",
    "A[入口] --> B[完成]",
    "```",
  ].join("\n");
  const html = render(source);

  assert.match(html, /class="chat-diagram-fallback"/);
  assert.match(html, /Rendering diagram/);
  assert.match(html, /class="language-mermaid"/);
  assert.match(html, /A\[入口\] --&gt; B\[完成\]/);
});

test("keeps Mermaid disabled for streamed progress and search results", () => {
  const source = "```mermaid\nflowchart TD\nA --> B\n```";
  const progress = render(source, true, "", false, false);
  const stream = render(source, true, "", true);
  const searched = render(source, true, "flowchart");

  assert.doesNotMatch(progress, /chat-diagram-fallback|chat-diagram-image/);
  assert.doesNotMatch(stream, /chat-diagram-status/);
  assert.match(searched, /<mark>flowchart<\/mark>/);
  assert.doesNotMatch(searched, /chat-diagram-fallback|chat-diagram-image/);
});
