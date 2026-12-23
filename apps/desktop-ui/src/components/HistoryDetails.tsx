import { useState, type ReactElement } from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import { historySummary } from "../app/history-summary.js";
import type { LocalizedView } from "../app/workbench.js";
import type { TranslationKey } from "../i18n/index.js";
import { ContextSources } from "./ContextSources.js";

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
        <ContextSources context={context} t={t} language={language} />
      )}
      {!!conversation.runs.length && (
        <details className="recent-runs">
          <summary>
            {t("recentRuns")} · {conversation.runs.length}
          </summary>
          {conversation.runs.map((run) => (
            <ContextSources
              key={run.sequence}
              context={run.context}
              t={t}
              language={language}
              heading={
                <>
                  {t(results[run.status])}{" "}
                  <time dateTime={run.occurredAt}>
                    {new Date(run.occurredAt).toLocaleString(language)}
                  </time>
                </>
              }
            />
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
