import assert from "node:assert/strict";
import test from "node:test";
import { chatMermaidSourceIssue } from "../src/features/conversation/chat-mermaid.js";

test("accepts bounded diagram source", () => {
  assert.equal(
    chatMermaidSourceIssue("flowchart TD\nA[入口] --> B[完成]"),
    undefined,
  );
});

test("rejects oversized, empty, config and action directives", () => {
  assert.equal(chatMermaidSourceIssue(""), "rejected");
  assert.equal(chatMermaidSourceIssue("a".repeat(8193)), "tooLarge");
  assert.equal(
    chatMermaidSourceIssue("flowchart TD\n".repeat(257)),
    "tooLarge",
  );
  assert.equal(
    chatMermaidSourceIssue(
      "%%{init: {securityLevel: 'loose'}}%%\nflowchart TD",
    ),
    "rejected",
  );
  assert.equal(
    chatMermaidSourceIssue(
      "---\nconfig:\n  securityLevel: loose\n---\nflowchart TD",
    ),
    "rejected",
  );
  assert.equal(
    chatMermaidSourceIssue(
      'flowchart TD\nA --> B\nclick B href "https://example.invalid"',
    ),
    "rejected",
  );
});
