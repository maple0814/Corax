import assert from "node:assert/strict";
import test from "node:test";
import { delegationIntent } from "@corax/protocol";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { revisionEvidence } from "../src/features/workbench/workflow-evidence.js";
import { workflowFollowup } from "../src/features/workbench/workflow-followup.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import { translate, type Language } from "../src/i18n/index.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";
import { retryFixture } from "./workflow-retry-fixture.js";

function preview(state: ConversationUiState, language: Language) {
  const view = state.plans![0];
  const { facts, graph } = revisionEvidence(state, view);
  const draft = workflowFollowup(
    (key) => translate(language, key),
    projectFlow(view, facts, graph),
  );
  if (draft) {
    assert.equal(delegationIntent(draft, { mode: "auto" }), "native");
    assert.doesNotMatch(
      draft,
      /check\.js|Create service|Verify service|first|second|sibling|fffffff/,
    );
  }
  return draft;
}

for (const language of ["zh-CN", "en-US"] as const) {
  test(`${language}: approved numbering maps to the exported order and each file action names its own attempt`, () => {
    const { state } = artifactAttemptFixture();
    // The verifier is first in the approved list but runs after creation.
    const steps = state.plans![0].revision.draft.steps;
    steps.reverse();
    state.instances = [];
    const draft = preview(state, language)!;
    assert.match(
      draft,
      /(?:步骤 1 · 步骤成功|Step 1 · Step succeeded) #16 · (?:终图步骤|Final graph step) 3/,
    );
    assert.match(
      draft,
      /(?:步骤 3 · 步骤成功|Step 3 · Step succeeded) #13 · (?:终图步骤|Final graph step) 1/,
    );
    assert.match(draft, /(?:第 2 次尝试 · 已创建|Attempt 2 · Created) #12/);
    assert.match(draft, /(?:第 1 次尝试 · 已校验|Attempt 1 · Verified) #15/);
    assert.equal(draft.match(/终图步骤|Final graph step/g)?.length, 2);
    state.facts![11].attempt = 1;
    assert(!preview(state, language));
  });

  test(`${language}: a run interruption never relabels a retry, dispatch or binding as an individual result`, () => {
    for (const through of [7, 8, 9]) {
      const state = retryFixture();
      const graph = state.workflows![0];
      const log = state.facts!;
      state.facts = [
        ...log.slice(0, through),
        { ...log[11], state: "interrupted", index: through + 1 },
      ];
      graph.status = "interrupted";
      Object.assign(graph.nodes[0], {
        state: "interrupted",
        evidence: through,
      });
      Object.assign(graph.nodes[1], { state: "interrupted", evidence: 5 });
      const draft = preview(state, language)!;
      assert.equal(
        draft.match(/未记录步骤终态|No step outcome recorded/g)?.length,
        2,
      );
      assert.deepEqual(draft.match(/(?:已中断|Interrupted) #\d+/g), [
        `${translate(language, "run_interrupted")} #${through + 1}`,
      ]);
      assert(draft.includes(translate(language, "run_bound") + " #5"));
      assert.equal(
        draft.includes(translate(language, "run_bound") + " #9"),
        through === 9,
      );
    }
  });

  test(`${language}: an interrupted creation retains only the second attempt's intent`, () => {
    const { state } = artifactAttemptFixture(true);
    const draft = preview(state, language)!;
    assert.match(
      draft,
      /(?:第 2 次尝试 · 写入未确认|Attempt 2 · Write unconfirmed) #11/,
    );
    assert.doesNotMatch(
      draft,
      /Created|Verified|已创建|已校验|(?:已中断|Interrupted) #11/,
    );
    assert(state.facts);
    state.facts.splice(8, 1);
    assert(!preview(state, language));
  });
}
