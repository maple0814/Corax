import assert from "node:assert/strict";
import test from "node:test";
import {
  delegationIntent,
  MAX_COMMAND_TEXT_BYTES,
  routePrompt,
} from "@corax/protocol";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { revisionEvidence } from "../src/features/workbench/workflow-evidence.js";
import { workflowFollowup } from "../src/features/workbench/workflow-followup.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import { translate, type Language } from "../src/i18n/index.js";
import { retryFixture } from "./workflow-retry-fixture.js";
import { comparisonFixture } from "./workflow-comparison-fixture.js";
import { controllableStep } from "../src/features/workbench/run-controls.js";

function question(state: ConversationUiState, language: Language = "en-US") {
  const view = state.plans!.at(-1)!;
  const { facts, graph } = revisionEvidence(state, view);
  return workflowFollowup(
    (k) => translate(language, k),
    projectFlow(view, facts, graph),
  );
}

test("a follow-up distinguishes a retry request from its receipt and stays an ordinary user turn", () => {
  const { state, graph } = comparisonFixture("after");
  graph.nodes.reverse();
  state.facts!.at(-2)!.detail = "/corax delegate PRIVATE_FEEDBACK_TEXT";
  state.plans!.at(-1)!.revision.draft.summary = "PRIVATE_FEEDBACK_PLAN";
  for (const language of ["zh-CN", "en-US"] as const) {
    const text = question(state, language)!;
    assert(text && Buffer.byteLength(text) < MAX_COMMAND_TEXT_BYTES);
    assert.equal(routePrompt(text), "native");
    for (const mode of ["auto", "suggest", "manual"] as const)
      assert.equal(delegationIntent(text, { mode }), "native");
    assert.match(text, /(?:Step 1 · Step succeeded|步骤 1 · 步骤成功) #11/);
    assert.match(text, /(?:Retry requested|请求重试) #6/);
    assert.match(text, /(?:Retry|重试) #7/);
    const attempts = text
      .split("\n")
      .filter((line) => /Attempt |次尝试/.test(line));
    assert.equal(attempts.length, 2);
    assert.match(attempts[0], /(?:Attempt 1|第 1 次尝试).*#2 .*#3 .*#6 .*#7$/);
    assert.match(
      attempts[1],
      /(?:Attempt 2|第 2 次尝试).*#8 .*#9 .*(?:Step succeeded|步骤成功) #11$/,
    );
    assert.doesNotMatch(
      attempts.join("\n"),
      /#4\b|#5\b|#10\b|first|second|same/,
    );
    assert.match(text, /(?:Completed|执行完成) #12/);
    assert.doesNotMatch(
      text,
      /PRIVATE_FEEDBACK|fixture-opinion|sibling|prior|\/corax/,
    );
  }
});

test("no follow-up for an unfinished, cross-conversation, duplicated or incomplete journal", () => {
  const state = retryFixture();
  assert(!question(retryFixture(11)));
  assert(!question({ ...state, sessionId: "another" }));
  assert(!question({ ...state, facts: state.facts!.slice(1) }));
  assert(!question({ ...state, runGaps: ["rev"] }));
  assert(
    !question({
      ...state,
      workflows: [...state.workflows!, ...state.workflows!],
    }),
  );
  state.workflows![0].nodes[0].retries = [6];
  assert(!question(state));
});

test("a stopped attempt and a skipped sibling do not imply a retry or a new dispatch", () => {
  const state = retryFixture();
  const log = state.facts!;
  const graph = state.workflows![0];
  state.facts = [
    ...log.slice(0, 3),
    { ...log[5], index: 4, detail: "stop_requested" },
    {
      ...log[1],
      index: 5,
      state: "cancelled",
      detail: "PRIVATE_FEEDBACK_STOP",
    },
    { ...log[11], index: 6, state: "failed" },
  ];
  graph.status = "failed";
  Object.assign(graph.nodes[0], {
    state: "cancelled",
    retries: [],
    evidence: 5,
  });
  Object.assign(graph.nodes[1], { state: "skipped", ms: 0, evidence: 0 });
  const text = question(state)!;
  assert.match(text, /Failed #6/);
  assert.match(text, /Step 1 · Cancelled #5/);
  assert.match(text, /Stop requested #4/);
  assert.match(text, /Attempt 1 .*Stop requested #4 .*Cancelled #5/);
  assert.match(text, /Step 2 · Skipped$/);
  assert.doesNotMatch(text, /PRIVATE_FEEDBACK|#0|Retry/);
});

test("single failures retain only their dispatch and binding receipts even without retained instances", () => {
  for (const count of [0, 1, 2]) {
    const state = retryFixture();
    const graph = state.workflows![0];
    const log = state.facts!;
    const evidence = count + 2;
    const error = "PRIVATE_FAILURE";
    state.instances = [];
    state.facts = [
      ...log.slice(0, count + 1),
      { ...log[1], index: evidence, state: "failed", detail: error },
      { ...log[11], index: evidence + 1, state: "failed" },
    ];
    graph.status = "failed";
    Object.assign(graph.nodes[0], {
      state: "failed",
      evidence,
      retries: [],
      error,
    });
    Object.assign(graph.nodes[1], { state: "skipped", ms: 0, evidence: 0 });
    for (const lang of ["zh-CN", "en-US"] as const) {
      const text = question(state, lang)!;
      const step = text.split("\n").at(-2)!;
      assert.match(step, new RegExp(`(?:Failed|失败) #${evidence}`));
      assert.equal(/No dispatch|没有派发记录/.test(step), count === 0);
      assert.equal(
        step.includes(translate(lang, "run_dispatch") + " #2"),
        count > 0,
      );
      assert.equal(
        step.includes(translate(lang, "workflowUnbound")),
        count === 1,
      );
      assert.equal(
        step.includes(translate(lang, "run_bound") + " #3"),
        count === 2,
      );
      assert.doesNotMatch(
        text,
        /PRIVATE_FAILURE|first|sibling|Attempt 1|第 1 次尝试/,
      );
      assert.equal(delegationIntent(text, { mode: "auto" }), "native");
    }
  }
});

test("a retry receipt is not evidence of a replacement dispatch, binding or result", () => {
  for (const through of [7, 8, 9]) {
    const state = retryFixture();
    const graph = state.workflows![0];
    const facts = state.facts!;
    state.facts = [
      ...facts.slice(0, through),
      { ...facts[11], state: "interrupted", index: through + 1 },
    ];
    graph.status = "interrupted";
    Object.assign(graph.nodes[0], { state: "interrupted", evidence: through });
    Object.assign(graph.nodes[1], { state: "interrupted", evidence: 5 });
    const text = question(state)!;
    assert.match(text, /Retry requested #6 .*Retry #7/);
    assert.doesNotMatch(text, /succeeded|Cancelled|Attempt 3/);
    assert.equal(text.includes("Attempt 2"), through >= 8);
    assert.equal(text.includes("Dispatched #8"), through >= 8);
    assert.equal(text.includes("Instance bound #9"), through === 9);
  }
});

test("an unconfirmed executor leaves the run failed and the sibling successful, without implying a second attempt", () => {
  const during = retryFixture(7, true);
  const row = during.instances!.find((x) => x.fact?.stepId === "a");
  assert(row?.state === "unknown" && row.end && during.activeRun);
  assert(!controllableStep(during, row) && !question(during));
  const state = retryFixture(9, true);
  for (const language of ["zh-CN", "en-US"] as const) {
    const text = question(state, language)!;
    assert.match(text, /(?:Failed|失败) #9/);
    assert.match(text, /(?:Step 1 · Unconfirmed|步骤 1 · 结果未知) #7/);
    assert.match(
      text,
      /(?:Retry requested|请求重试) #6 → (?:Unconfirmed|结果未知) #7/,
    );
    assert.match(text, /(?:Step 2 · Step succeeded|步骤 2 · 步骤成功) #8/);
    assert.doesNotMatch(
      text,
      /executor_unknown|Attempt 2|第 2 次尝试|已取消|Cancelled/,
    );
    assert.equal(delegationIntent(text, { mode: "auto" }), "native");
  }
  state.workflows![0].nodes[0].error = "timeout";
  assert(!question(state));
});

test("an automatic retry with a failed replacement does not invent a stop request or expose its error", () => {
  const state = retryFixture();
  const graph = state.workflows![0];
  const facts = state.facts!;
  facts.splice(5, 1);
  facts.forEach((f, i) => {
    f.index = i + 1;
  });
  Object.assign(facts[9], { state: "failed", detail: "private_error" });
  facts[10].state = "failed";
  graph.status = "failed";
  Object.assign(graph.nodes[0], {
    state: "failed",
    error: "private_error",
    retries: [6],
    evidence: 10,
  });
  graph.nodes[1].evidence = 9;
  const text = question(state)!;
  assert.match(text, /Attempt 1 .*Retry #6/);
  assert.match(
    text,
    /Attempt 2 .*Dispatched #7 .*Instance bound #8 .*Failed #10/,
  );
  assert.doesNotMatch(text, /private_error|requested|Attempt 3/);
});

test("only a matching creation receipt upgrades an unconfirmed intent; neither includes a path or the worker error", () => {
  const state = retryFixture();
  const view = state.plans![0];
  const log = state.facts!;
  const graph = state.workflows![0];
  const file = "private-output.txt",
    sha256 = "a".repeat(64);
  Object.assign(view.revision.draft.steps[0], {
    expectedArtifacts: [file],
    workspaceScope: [file],
    allowedCapabilities: ["create"],
  });
  const intent = {
    ...log[1],
    index: 4,
    state: "intent" as const,
    file,
    sha256,
  };
  state.facts = [
    ...log.slice(0, 3),
    intent,
    { ...log[1], index: 5, state: "failed", detail: "private_error" },
    { ...log[11], index: 6, state: "failed" },
  ];
  graph.status = "failed";
  Object.assign(graph.nodes[0], {
    state: "failed",
    retries: [],
    evidence: 5,
    error: "private_error",
  });
  Object.assign(graph.nodes[1], { state: "skipped", ms: 0, evidence: 0 });
  graph.artifacts = [
    { stepId: "a", action: "unconfirmed", file, sha256, index: 4 },
  ];
  const text = question(state)!;
  assert.match(text, /Write unconfirmed #4/);
  assert.doesNotMatch(text, /private|Created|aaaaaa/);
  graph.artifacts[0].action = "created";
  assert(!question(state));
  state.facts.splice(4, 0, { ...intent, index: 5, state: "created" });
  state.facts[5].index = 6;
  state.facts[6].index = 7;
  graph.artifacts[0].index = 5;
  graph.nodes[0].evidence = 6;
  const created = question(state)!;
  assert.match(created, /Created #5/);
  assert.match(created, /Failed #6/);
  assert.doesNotMatch(created, /private|unconfirmed #|aaaaaa/);
});
