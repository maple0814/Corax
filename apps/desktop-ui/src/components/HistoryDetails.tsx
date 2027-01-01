import { runtimeNames } from "@corax/protocol";
import { Disclosure, DisclosureTitle } from "./ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { useTimestamp } from "../features/preferences/runtime.js";
import { useState, type ReactElement } from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import { historySummary } from "../app/history-summary.js";
import type { Localized, LocalizedView } from "../app/workbench.js";
import type { RunRecipient } from "../features/workbench/recent-run.js";
import type { TranslationKey } from "../i18n/index.js";
import { ContextSources } from "./ContextSources.js";

const results = {
  completed: "turnComplete",
  interrupted: "turnStopped",
  failed: "executionError",
  unconfirmed: "runStartUnconfirmed",
} as const;

function Recipient({ request, t }: Localized & { request?: RunRecipient }) {
  if (!request) return <small>{t("runRecipientUnknown")}</small>;
  if (request.source === "compact") return <span>{t("runCompact")}</span>;
  return (
    <>
      <span>
        {t("apiRequestedModel")} ·{" "}
        {request.source === "api"
          ? request.agent
            ? runtimeNames[request.agent]
            : "API"
          : "Codex"}{" "}
        · <bdi>{request.model}</bdi>
      </span>
      {request.source === "api" ? (
        <small>
          {t("apiRequestedConnection")}{" "}
          {request.stationName && <bdi>{request.stationName} · </bdi>}
          <code>{request.connectionId}</code>
        </small>
      ) : (
        request.effort && (
          <small>
            {t("reasoningEffort")} · {request.effort}
          </small>
        )
      )}
    </>
  );
}

export function HistoryDetails({
  conversation,
  t,
  language,
}: LocalizedView & { conversation: ConversationUiState }): ReactElement {
  const timestamp = useTimestamp();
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
  const includesAttempts = conversation.runs.some(
    (r) => r.status === "unconfirmed",
  );
  return (
    <div className="history-details">
      {context && (
        <ContextSources context={context} t={t} language={language} />
      )}
      {!!conversation.runs.length && (
        <Disclosure className="recent-runs">
          <DisclosureTitle>
            {t(includesAttempts ? "recentRequests" : "recentRuns")} ·{" "}
            {conversation.runs.length}
          </DisclosureTitle>
          {conversation.runs.map((run) => (
            <ContextSources
              key={run.sequence}
              context={run.context}
              t={t}
              language={language}
              heading={
                <>
                  {t(run.recovered ? "runRecovered" : results[run.status])}{" "}
                  <time dateTime={run.occurredAt}>
                    {timestamp(run.occurredAt, true)}
                  </time>
                  <span className="run-recipient">
                    <Recipient request={run.recipient} t={t} />
                    {run.recipient && (
                      <small>
                        {t("instanceFirstEvent").replace(
                          "{number}",
                          String(run.recipient.firstSeq),
                        )}
                      </small>
                    )}
                  </span>
                </>
              }
            />
          ))}
        </Disclosure>
      )}
      <Button
        className="copy-history-summary"
        type="button"
        onClick={() => void copy()}
      >
        {t("copyHistorySummary")}
      </Button>
      {feedback && <span role="status">{t(feedback)}</span>}
    </div>
  );
}
