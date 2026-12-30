import { Popover } from "@base-ui/react/popover";
import { useRef } from "react";
import { FloatingPanel } from "../../components/ui/FloatingPanel.js";
import { useTimestamp } from "../preferences/runtime.js";
import type { LocalizedView } from "../../app/workbench.js";
import type { AnswerSummary } from "./answer-summary.js";

export function AnswerMeta({
  summary,
  t,
  language,
}: LocalizedView & { summary: AnswerSummary }) {
  const timestamp = useTimestamp();
  const host = useRef<HTMLDivElement>(null);
  const { timing, totals } = summary;
  if (!timing?.outcome) return null;
  const endedAt =
    timing.endedAt && Date.parse(timing.endedAt) >= Date.parse(timing.startedAt)
      ? timing.endedAt
      : undefined;
  const format = (n: number) => n.toLocaleString(language);
  return (
    <div className="answer-meta" ref={host}>
      {totals?.total === undefined ? (
        <span>{t("turnUsageUnavailable")}</span>
      ) : (
        <Popover.Root>
          <Popover.Trigger
            type="button"
            className="answer-usage"
            title={t("turnUsage")}
          >
            {t("answerTokens").replace("{count}", format(totals.total))}
            {totals.partial ? "*" : ""}
          </Popover.Trigger>
          <FloatingPanel
            container={host}
            className="answer-breakdown"
            label={t("turnUsage")}
            side="top"
          >
            <strong>{t("turnUsage")}</strong>
            {(
              [
                ["turnUsageInput", totals.input],
                ["turnUsageOutput", totals.output],
                ["conversationMetricsCachedInput", totals.cachedInput],
                ["turnUsageTotal", totals.total],
              ] as const
            ).map(([key, n]) =>
              n === undefined ? null : (
                <span key={key}>
                  {t(key)} <b>{format(n)}</b>
                </span>
              ),
            )}
            {totals.partial && <small>{t("meterPartial")}</small>}
          </FloatingPanel>
        </Popover.Root>
      )}
      {endedAt && (
        <time
          className="message-ended-at"
          dateTime={endedAt}
          title={timestamp(endedAt, true)}
          aria-label={t("turnEndedAt").replace(
            "{time}",
            timestamp(endedAt, true),
          )}
        >
          {timestamp(endedAt)}
        </time>
      )}
    </div>
  );
}
