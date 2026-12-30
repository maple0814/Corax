import { inputWindow } from "@corax/protocol";
import { Meter } from "@base-ui/react/meter";
import { Popover } from "@base-ui/react/popover";
import { useRef } from "react";
import type { ConversationTurnTiming } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import { FloatingPanel } from "../../components/ui/FloatingPanel.js";
import type { ConversationTurnUsage } from "./turn-usage.js";

function formatTokens(value: number | null | undefined, language: string) {
  return value == null ? "—" : value.toLocaleString(language);
}

function formatCompactTokens(value: number, language: string) {
  const compact = (count: number, suffix: string) =>
    `${(count / (suffix === "m" ? 1_000_000 : 1_000)).toLocaleString(language, { maximumFractionDigits: 1 })}${suffix}`;
  if (value >= 1_000_000) return compact(value, "m");
  if (value >= 1_000) return compact(value, "k");
  return value.toLocaleString(language);
}

function nativeContext(usage?: ConversationTurnUsage, language = "en-US") {
  if (!usage || usage.source !== "native") return;
  const window = inputWindow(usage.usage);
  if (!window) return;
  return {
    input: usage.usage.input,
    limit: usage.usage.window!,
    percent: window.percent,
    remaining: window.remaining,
    inputLabel: formatCompactTokens(usage.usage.input, language),
    limitLabel: formatCompactTokens(usage.usage.window!, language),
  };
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
      <div
        className="conversation-turn-usage"
        data-source="native"
        data-status={window ? "available" : "unavailable"}
      >
        <div className="conversation-turn-usage-heading">
          <strong>{t("turnUsageContext")}</strong>
          {window ? (
            <span className="conversation-turn-usage-reading">
              {formatCompactTokens(usage.usage.input, language)}/
              {formatCompactTokens(usage.usage.window!, language)} (
              {window.percent}%)
            </span>
          ) : (
            <span>
              {t(
                windowConflict
                  ? "turnUsageWindowConflict"
                  : "turnUsageWindowUnavailable",
              )}
            </span>
          )}
        </div>
        {window ? (
          <>
            <Meter.Root
              className="conversation-turn-usage-meter"
              min={0}
              max={100}
              value={window.percent}
              aria-label={t("turnUsageContext")}
            >
              <Meter.Track className="conversation-turn-usage-track">
                <Meter.Indicator className="conversation-turn-usage-indicator" />
              </Meter.Track>
            </Meter.Root>
            <div className="conversation-turn-usage-details">
              <span>{t("turnUsageNative")}</span>
              <span>
                {t("turnUsageInput")} ·{" "}
                {formatTokens(usage.usage.input, language)}
              </span>
              <span>
                {t("turnUsageCumulative")} ·{" "}
                {formatTokens(usage.usage.total, language)}
              </span>
              <span>
                {window.remaining.toLocaleString(language)}{" "}
                {t("turnUsageRemaining")}
              </span>
            </div>
          </>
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
  const container = useRef<HTMLDivElement>(null);
  const usage = timing
    ? usages.find((entry) => entry.turnId === timing.turnId)
    : undefined;
  const active = timing?.turnId === activeTurnId;
  const context = nativeContext(usage, language);
  const unavailable =
    usage?.source === "api"
      ? t("turnUsageWindowUnavailable")
      : t(active ? "turnUsagePending" : "turnUsageUnavailable");
  const label = context
    ? `${t("turnUsageContext")} · ${context.inputLabel}/${context.limitLabel} (${context.percent}%)`
    : `${t("turnUsageContext")} · ${unavailable}`;
  if (!timing) return null;

  return (
    <div className="composer-context-usage" ref={container}>
      <Popover.Root>
        <Popover.Trigger
          type="button"
          openOnHover
          delay={180}
          closeDelay={180}
          className="composer-context-ring"
          data-status={context ? "available" : "unavailable"}
          aria-label={label}
          title={label}
        >
          <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
            <circle
              className="composer-context-ring-track"
              cx="15"
              cy="15"
              r="11"
            />
            {context && (
              <circle
                className="composer-context-ring-value"
                cx="15"
                cy="15"
                r="11"
                strokeDasharray={`${2 * Math.PI * 11}`}
                strokeDashoffset={`${2 * Math.PI * 11 * (1 - context.percent / 100)}`}
              />
            )}
          </svg>
        </Popover.Trigger>
        <FloatingPanel
          container={container}
          className="context-usage-popover"
          label={t("turnUsageContext")}
          side="top"
          align="end"
        >
          <TurnUsageSummary
            usage={usage}
            active={active}
            t={t}
            language={language}
          />
        </FloatingPanel>
      </Popover.Root>
    </div>
  );
}
