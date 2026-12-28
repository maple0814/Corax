import assert from "node:assert/strict";
import test from "node:test";
import { defaultLanguage, failureKey, translate } from "../src/i18n/index.js";

test("development defaults to Chinese and stable failures have distinct bilingual guidance", () => {
  assert.equal(defaultLanguage, "zh-CN");
  for (const code of [
    "codex_not_found",
    "codex_auth_required",
    "codex_timeout",
    "codex_protocol_error",
    "codex_process_exited",
    "unsupported_protocol_version",
    "interrupt_failed",
  ]) {
    const key = failureKey(code);
    assert.notEqual(key, "commandFailed");
    const zh = translate("zh-CN", key);
    const en = translate("en-US", key);
    assert.match(zh, /\p{Script=Han}/u);
    assert.match(en, /[a-z]/i);
    assert.notEqual(zh, en);
  }
  assert.notEqual(
    translate("zh-CN", "stopRequested"),
    translate("zh-CN", "turnStopped"),
  );
});

test("composer and orchestration guidance avoid middle-dot separators", () => {
  for (const language of ["zh-CN", "en-US"] as const) {
    for (const key of [
      "composerHint",
      "composerHintModEnter",
      "commandMigration",
      "suggestDraft",
      "autoDraft",
    ] as const) {
      assert(!translate(language, key).includes("·"), `${language}.${key}`);
    }
  }
});
