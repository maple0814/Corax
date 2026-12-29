import { inputWindow } from "@corax/protocol";
import { Meter } from "@base-ui/react/meter";
import type { ConversationTurnTiming } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import type { ConversationTurnUsage } from "./turn-usage.js";

function formatTokens(value: number | null | undefined, language: string) {
  return value == null ? "—" : value.toLocaleString(language);
}

function UsageMetric({ label, value }: { label: string; value: string }) {
  return (
    <span className="conversation-turn-usage-metric">
      <small>{label}</small>
      <strong>{value}</strong>
    </span>
  );
}

export function TurnUsageSummary({
  usage,
  active,
  t,
  language,
}: {
  usage?: ConversationTurnUsage;
  active: boolean;
  t: LocalizedView["t"];
  language: string;
}) {
  if (!usage) {
    return (
      <div className="conversation-turn-usage" data-status="unavailable">
        <strong>{t("turnUsage")}</strong>
        <span>{t(active ? "turnUsagePending" : "turnUsageUnavailable")}</span>
      </div>
    );
  }
  if (usage.source === "native") {
    const window = inputWindow(usage.usage);
    const windowConflict =
      usage.usage.window !== null && usage.usage.input > usage.usage.window;
    return (
      <div className="conversation-turn-usage" data-source="native">
        <div className="conversation-turn-usage-heading">
          <strong>{t("turnUsage")}</strong>
          <span>{t("turnUsageNative")}</span>
        </div>
        <div className="conversation-turn-usage-metrics">
          <UsageMetric
            label={t("turnUsageInput")}
            value={formatTokens(usage.usage.input, language)}
          />
          <UsageMetric
            label={t("turnUsageCumulative")}
            value={formatTokens(usage.usage.total, language)}
          />
          <UsageMetric
            label={t("turnUsageWindow")}
            value={formatTokens(usage.usage.window, language)}
          />
        </div>
        {window ? (
          <div className="conversation-turn-usage-context">
            <small className="conversation-turn-usage-context-label">
              {t("turnUsageContext")}
            </small>
            <Meter.Root
              render={<meter min={0} max={100} />}
              min={0}
              max={100}
              value={window.percent}
              aria-label={t("turnUsageContext")}
            />
            <span>
              {window.percent}% · {window.remaining.toLocaleString(language)}{" "}
              {t("turnUsageRemaining")}
            </span>
          </div>
        ) : (
          <small>
            {t(
              windowConflict
                ? "turnUsageWindowConflict"
                : "turnUsageWindowUnavailable",
            )}
          </small>
        )}
      </div>
    );
  }
  return (
    <div className="conversation-turn-usage" data-source="api">
      <div className="conversation-turn-usage-heading">
        <strong>{t("turnUsage")}</strong>
        <span>{t("turnUsageApi")}</span>
      </div>
      {usage.responses.map((response, index) => (
        <div className="conversation-turn-usage-response" key={index}>
          {usage.responses.length > 1 && (
            <small>
              {t("turnUsageResponse").replace("{number}", String(index + 1))}
            </small>
          )}
          {response.usage ? (
            <div className="conversation-turn-usage-metrics">
              <UsageMetric
                label={t("turnUsageInput")}
                value={formatTokens(response.usage.input, language)}
              />
              <UsageMetric
                label={t("turnUsageOutput")}
                value={formatTokens(response.usage.output, language)}
              />
              <UsageMetric
                label={t("turnUsageTotal")}
                value={formatTokens(response.usage.total, language)}
              />
            </div>
          ) : (
            <span>{t("turnUsageUnavailable")}</span>
          )}
        </div>
      ))}
    </div>
  );
}

export function ConversationTurnContext({
  timings,
  usages,
  activeTurnId,
  t,
  language,
}: LocalizedView & {
  timings: readonly ConversationTurnTiming[];
  usages: readonly ConversationTurnUsage[];
  activeTurnId?: string;
}) {
  const timing = activeTurnId
    ? timings.find((entry) => entry.turnId === activeTurnId)
    : timings.at(-1);
  if (!timing) return null;

  return (
    <aside className="conversation-context-footer" aria-label={t("turnUsage")}>
      <TurnUsageSummary
        usage={usages.find((entry) => entry.turnId === timing.turnId)}
        active={timing.turnId === activeTurnId}
        t={t}
        language={language}
      />
    </aside>
  );
}
