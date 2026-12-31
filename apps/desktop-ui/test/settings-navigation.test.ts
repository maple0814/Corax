import test from "node:test";
import assert from "node:assert/strict";
import { settingsResults } from "../src/features/preferences/settings-catalog.js";

const search = (query: string, memory = true, extensions = true) =>
  settingsResults(query, { memory, extensions }).flatMap(
    (group) => group.items,
  );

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
  assert.deepEqual(search("memory", false, true), []);
  assert.deepEqual(search("skills", true, false), []);
  assert.deepEqual(search("记忆", true, false), [{ id: "memory" }]);
});
