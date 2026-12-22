import { useState, type ReactElement } from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import { historySummary } from "../app/history-summary.js";
import type { LocalizedView } from "../app/workbench.js";
import type { TranslationKey } from "../i18n/index.js";

const sources = {
  request: "contextRequest",
  workspace: "localWorkspace",
  history: "contextHistory",
  agents: "contextAgents",
  standards: "contextStandards",
} as const;
const states = {
  missing: "contextMissing",
  unavailable: "contextUnreadable",
  empty: "contextEmpty",
  included: "contextIncluded",
} as const;
const results = {
  completed: "turnComplete",
  interrupted: "turnStopped",
  failed: "executionError",
} as const;

export function HistoryDetails({
  conversation,
  t,
  language,
}: LocalizedView & { conversation: ConversationUiState }): ReactElement {
  const [feedback, setFeedback] = useState<TranslationKey>();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(historySummary(conversation));
      setFeedback("summaryCopied");
    } catch {
      setFeedback("summaryCopyFailed");
    }
  };
  const context = conversation.context;
  return (
    <div className="history-details">
      {context && (
        <details className="context-sources">
          <summary>
            {t("contextSources")} ·{" "}
            {t("estimatedTokens").replace(
              "{count}",
              context.tokenEstimate.toLocaleString(language),
            )}
          </summary>
          {context.fragments.map((fragment) => (
            <div key={fragment.source}>
              <span>{t(sources[fragment.source])}</span>
              <small>
                {fragment.state === "included"
                  ? t("contextBytes").replace("{count}", String(fragment.bytes))
                  : t(states[fragment.state])}
                {fragment.truncated && ` · ${t("contextTruncated")}`}
                {fragment.redacted && ` · ${t("contextRedacted")}`}
              </small>
            </div>
          ))}
        </details>
      )}
      {!!conversation.runs.length && (
        <details>
          <summary>
            {t("recentRuns")} · {conversation.runs.length}
          </summary>
          {conversation.runs.map((run) => (
            <div key={run.sequence}>
              <span>{t(results[run.status])}</span>
              <time dateTime={run.occurredAt}>
                {new Date(run.occurredAt).toLocaleString(language)}
              </time>
            </div>
          ))}
        </details>
      )}
      <button
        className="copy-history-summary"
        type="button"
        onClick={() => void copy()}
      >
        {t("copyHistorySummary")}
      </button>
      {feedback && <span role="status">{t(feedback)}</span>}
    </div>
  );
}
