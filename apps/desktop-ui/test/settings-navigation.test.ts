import test from "node:test";
import assert from "node:assert/strict";
import { settingsResults } from "../src/features/preferences/settings-catalog.js";
import type { SessionRow } from "../src/app/session-labels.js";
import { sidebarSessions } from "../src/features/sessions/sidebar-sessions.js";

const search = (query: string, memory = true) =>
  settingsResults(query, { memory }).flatMap((group) => group.items);

test("settings search resolves either language to a single destination and respects available project features", () => {
  assert.deepEqual(search(" 桌面通知 "), [{ id: "notifications" }]);
  assert.deepEqual(search("DESKTOP NOTIFICATIONS"), search("桌面通知"));
  assert.deepEqual(search("Quiet hours"), [
    { id: "notifications", target: "noticeHours" },
  ]);
  assert.deepEqual(search("回车"), [
    { id: "conversation", target: "sendShortcut" },
  ]);
  assert.deepEqual(search("Feishu"), [
    { id: "channels", target: "channelFeishu" },
  ]);
  assert.equal(search("字号").length, 4);
  assert.deepEqual(search("memory", false), []);
  assert.deepEqual(search("记忆"), [{ id: "memory" }]);
});

test("each extension has a bilingual destination and independent discovery control", () => {
  for (const [title, query, id, type] of [
    ["MCP 服务器", "mcp servers", "mcp", "mcp"],
    ["技能", "skills", "skills", "skill"],
    ["钩子", "hooks", "hooks", "hook"],
    ["计算机使用", "computer use", "computer", "computer"],
  ]) {
    for (const word of [title, query]) {
      const hits = search(word, false);
      assert.deepEqual(hits[0], { id });
      assert(hits.every((hit) => hit.id === id));
      assert(hits.some((hit) => hit.target === "extDiscovery_" + type));
    }
  }
  assert.deepEqual(search("/skill review"), [
    { id: "skills", target: "extReviewSkill" },
  ]);
  assert.deepEqual(
    search("extensions").map((hit) => hit.id),
    ["mcp", "skills", "hooks", "computer"],
  );
});

test("list preferences preserve the cursor order in storage and keep closed conversations accessible", () => {
  const rows: SessionRow[] = [
    "current",
    "earlier",
    "pinned",
    "archived",
    "active",
  ].map((id, i) => ({
    id,
    number: i + 1,
    threadId: id,
    workspace: "/project",
    status: id === "active" ? "idle" : "closed",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: `2026-01-0${5 - i}T00:00:00Z`,
    marks: {
      revision: 1,
      pinned: id === "pinned",
      archived: id === "archived",
      favorite: false,
    },
  }));
  const preferences = { showCompleted: false, sessionSort: "oldest" as const };
  const ids = (items: SessionRow[]) => items.map((r) => r.id);
  assert.deepEqual(ids(sidebarSessions(rows, preferences, "current", false)), [
    "active",
    "pinned",
    "current",
  ]);
  assert.deepEqual(ids(sidebarSessions(rows, preferences, "current", true)), [
    "active",
    "pinned",
    "earlier",
    "current",
  ]);
  assert.deepEqual(
    ids(
      sidebarSessions(
        rows,
        { showCompleted: true, sessionSort: "recent" },
        undefined,
        false,
      ),
    ),
    ["current", "earlier", "pinned", "active"],
  );
  assert.equal(rows[0].id, "current");
});
