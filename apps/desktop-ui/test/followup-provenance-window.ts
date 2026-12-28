import type { ConversationUiState } from "../src/app/conversation-state.js";
import { translate, type Language } from "../src/i18n/index.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";

export async function verifyFollowupProvenance(
  render: (
    conversation: ConversationUiState,
    language: Language,
  ) => Promise<void>,
  one: (selector: string) => HTMLElement | null,
  click: (selector: string) => Promise<void>,
) {
  for (const language of ["zh-CN", "en-US"] as const) {
    const { state } = artifactAttemptFixture();
    state.plans![0].revision.draft.steps.reverse();
    state.threadId = "provenance-" + language;
    state.historyReadOnly = false;
    await render(state, language);
    await click(".workflow-followup summary");
    const preview = one(".workflow-followup pre")?.textContent;
    const numbered = (
      key: "workflowAttempt" | "followupGraphStep",
      n: number,
    ) => translate(language, key).replace("{number}", String(n));
    if (
      !preview ||
      !preview.includes(`#16 · ${numbered("followupGraphStep", 3)}`) ||
      !preview.includes(`#13 · ${numbered("followupGraphStep", 1)}`) ||
      !preview.includes(
        `${numbered("workflowAttempt", 2)} · ${translate(language, "run_created")} #12`,
      ) ||
      !preview.includes(
        `${numbered("workflowAttempt", 1)} · ${translate(language, "run_verified")} #15`,
      ) ||
      preview.includes("check.js") ||
      one(".workflow-followup button:disabled")
    )
      throw new Error("followup_provenance_mismatch");
    await click(".workflow-followup button");
    if (one(".followup-result")?.textContent !== preview)
      throw new Error("followup_provenance_draft");
    await click(".activity-drawer-toggle");
    await click('[data-panel="workflow"]');
    await render(
      { ...state, facts: state.facts!.filter((f) => f.index !== 12) },
      language,
    );
    if (
      one(".workflow-followup") ||
      one(".followup-result")?.textContent !== preview
    )
      throw new Error("followup_provenance_gap");
    const interrupted = artifactAttemptFixture(true).state;
    interrupted.threadId = "interrupted-" + language;
    interrupted.historyReadOnly = false;
    await render(interrupted, language);
    const label = translate(language, "followupNoOutcome");
    const summary = one(".workflow-node summary")?.textContent;
    const draft = one(".workflow-followup pre")?.textContent;
    if (
      !summary?.includes(label) ||
      !draft?.includes(label) ||
      !draft.includes(translate(language, "run_interrupted") + " #12") ||
      !draft.includes(translate(language, "flowUnconfirmed") + " #11") ||
      one(".followup-result")?.textContent
    )
      throw new Error("interrupted_step_outcome");
    await click(".workflow-followup summary");
    await click(".workflow-followup button");
    if (one(".followup-result")?.textContent !== draft)
      throw new Error("interrupted_step_draft");
    await click(".activity-drawer-toggle");
    await click('[data-panel="workflow"]');
  }
}
