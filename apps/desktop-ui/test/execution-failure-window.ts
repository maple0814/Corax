import type { ConversationUiState } from "../src/app/conversation-state.js";
import { translate, type Language } from "../src/i18n/index.js";
import { failedAttempt } from "./execution-failure-fixture.js";

export async function verifyFailureDisplay(
  render: (state: ConversationUiState, language: Language) => Promise<void>,
  one: (selector: string) => HTMLElement | null,
  click: (selector: string) => Promise<void>,
) {
  for (const language of ["zh-CN", "en-US"] as const) {
    for (const [code, label] of [
      ["executor_codex_auth", "stepCodexAuth"],
      ["executor_codex_stream_lost", "stepCodexStreamLost"],
      ["executor_failed", "stepExecutorFailed"],
    ] as const) {
      const state = failedAttempt(code);
      const reason = translate(language, label);
      await render(state, language);
      const draft = one(".workflow-followup pre")?.textContent;
      if (
        one('.workflow .workflow-node.failed [role="alert"]')?.textContent !==
          reason ||
        !draft ||
        draft.includes(reason) ||
        draft.includes(code) ||
        !draft.includes("#4") ||
        !draft.includes("#5")
      )
        throw new Error("failure_workflow_detail");
      await click(".workflow .workflow-attempt button");
      if (
        !one(".instance-detail")?.textContent?.includes(reason) ||
        one(".instance-detail")?.textContent?.includes(code) ||
        !one(".instance-attempt")?.textContent?.endsWith("#4") ||
        one(".attempt-actions")
      )
        throw new Error("failure_instance_detail");
      await click('[data-panel="workflow"]');
    }
  }
}
