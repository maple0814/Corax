import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPolicy,
  delegationIntent,
  isCoraxCommand,
  isNativeSlashCommand,
  orchestrationInput,
  orchestrationModes,
  routePrompt,
} from "../src/index.js";

test("native commands pass through while Corax-owned commands stay reserved", () => {
  for (const text of ["  /model gpt", "/resume\n/corax delegate check"]) {
    assert.equal(routePrompt(text), "unsupported", text);
    const cmd = { type: "turn.send", sessionId: "session-1", text };
    assert.ok(isCoraxCommand(cmd));
    assert.equal(isCoraxCommand({ ...cmd, executor: "chosen" }), false);
  }
  for (const text of [
    "/permissions",
    "/PLAN task",
    "/plan-extra_2 @codex work",
    "/tmp",
    "/review",
    "/feedback details",
  ])
    assert.equal(routePrompt(text), "native", text);
  assert.equal(isNativeSlashCommand("/review details"), true);
  assert.equal(isNativeSlashCommand("/model gpt"), false);
  assert.equal(isNativeSlashCommand("/resume old"), false);
  assert.equal(isNativeSlashCommand("/corax status"), false);
  for (const text of [
    "> /resume",
    "`/model`",
    "```\n/permissions\n```",
    "请解释 /model",
    "/tmp/source.ts",
    "/index.ts",
    "// comment",
    "/",
    "/skill review task",
  ])
    assert.equal(routePrompt(text), "native", text);
  assert.equal(routePrompt("/corax invalid"), "invalid");
  assert.equal(routePrompt("/plan /model"), "plan");
  assert.equal(routePrompt("/corax delegate /model"), "orchestrate");
});

test("dismissing orchestration cannot expose a second instruction or reactivate an implicit policy", () => {
  for (const mode of orchestrationModes) {
    const policy = { ...defaultPolicy, mode };
    const implicit = orchestrationInput("分别检查 A", policy);
    assert.equal(implicit.enabled, mode !== "manual");
    assert.equal(implicit.intent, mode === "manual" ? "native" : mode);
    for (const text of [
      "@codex 分别检查 A",
      "/corax parallel @codex 请委派：检查 A",
      "请帮我编排 A",
      "orchestrate A",
      "@codex /corax delegate @executor A",
      "@codex /plan A",
      "@codex /skill example",
      "/corax delegate /model other",
      "@codex /corax stop",
      "@codex ordinary task",
    ]) {
      const draft = orchestrationInput(text, policy);
      assert.equal(draft.enabled, true, text);
      for (const prefix of ["这次自己做：", "Do it yourself: "]) {
        const off = (draft.optOut ? prefix : "") + draft.toggled;
        assert.equal(routePrompt(off), "native", text);
        assert.equal(delegationIntent(off, policy), "native", text);
        if (text === "@codex ordinary task") assert.equal(off, "ordinary task");
      }
    }
  }
});

test("explicit requests allow a per-turn selection; hints, quoted addresses and Plan do not", () => {
  const withExecutor = (text: string) =>
    isCoraxCommand({
      type: "turn.send",
      sessionId: "session-1",
      text,
      executor: "chosen",
    });
  for (const text of ["请委派：检查", "orchestrate build", "请帮我并行处理 A"])
    assert.ok(withExecutor(text));
  for (const text of [
    "分别检查 A",
    "> 请委派：检查",
    "`@executor task`",
    "请编排版面",
    "这次自己做：@codex A",
    "/plan @executor task",
  ])
    assert.equal(withExecutor(text), false);
});

test("a final no-delegation clause overrides hints but does not parse commands in the body", () => {
  for (const text of [
    "分别检查 A，这次自己做，不要委派",
    "分别检查 A，本次自己做",
    "分别检查 A，请这一轮不编排。",
    "独立核验 A；本轮不委派",
    "请并行分析 A 和 B，请不要编排",
    "请并行分析 A 和 B。请这次自己做！",
    "独立核验 A\n不要委派。  ",
    "parallelize A; Do it yourself.",
    "independently verify A, please do not delegate!",
    "parallelize A: don't delegate",
    "parallelize A: please don't delegate this time!",
    "independently verify B, do it yourself this turn.",
  ]) {
    for (const policy of [
      undefined,
      ...orchestrationModes.map((mode) => ({ ...defaultPolicy, mode })),
    ]) {
      const input = orchestrationInput(text, policy);
      assert.equal(input.intent, "native", text);
      assert.equal(input.enabled, false);
      assert.equal(
        orchestrationInput(input.toggled, policy).intent,
        "explicit",
      );
    }
    assert(
      !isCoraxCommand({
        type: "turn.send",
        sessionId: "s",
        text,
        executor: "other",
      }),
    );
  }
  const auto = { ...defaultPolicy, mode: "auto" as const };
  for (const text of [
    "分别检查 A，解释“这次自己做”",
    "分别检查 A，`不要委派`",
    "分别检查 A\n> 不要委派",
    "分别检查 A，了解这次自己做",
    "分别检查 A，本次自己做的修改",
    "分别检查 A，看看本轮不委派",
    "分别检查 A，自己做",
    "分别检查 A，不编排页面",
    "parallelize A, don't delegate this time-consuming task",
    "independently verify A, do not delegate credentials",
  ])
    assert.equal(delegationIntent(text, auto), "auto", text);
  assert.equal(delegationIntent("@codex A，不要委派", auto), "explicit");
  assert.equal(routePrompt("/plan 分别检查 A，不要委派"), "plan");
});

test("punctuation inside a quoted or code example cannot cancel a policy hint", () => {
  for (const text of [
    "分别检查 A\n> 示例，不要委派",
    "分别检查 A\n> 示例，本次自己做",
    "分别检查 A\n```\n示例，本轮不编排",
    "parallelize A\n    example: do not delegate this time",
    "parallelize A\r\n  >> example: please don't delegate.",
    "分别检查 A\n    示例。这次自己做",
    "分别检查 A\n\t不要委派",
    "分别检查 A\n```txt\n示例，不要委派",
    "parallelize A\n~~~~\n~~~\nexample; do not delegate",
  ]) {
    assert.equal(orchestrationInput(text).intent, "unknown", text);
    for (const mode of ["suggest", "auto"] as const) {
      const policy = { ...defaultPolicy, mode };
      assert.equal(delegationIntent(text, policy), mode, text);
      assert.equal(orchestrationInput(text, policy).enabled, true, text);
    }
  }
  for (const text of [
    "分别检查 A\n> 示例，不要委派\n\n这次自己做",
    "parallelize A\r\n```txt\r\nexample\r\n````\r\nDo it yourself!",
    "分别检查 A\n~~~\n示例\n~~~\n  不要委派",
  ])
    assert.equal(orchestrationInput(text).intent, "native", text);
});
