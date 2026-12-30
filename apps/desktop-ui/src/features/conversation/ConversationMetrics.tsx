import type { ProviderSettings } from "@corax/protocol";
import { instanceContext } from "./model-meter.js";
import { currentInstance, activeTotals } from "./active-meter.js";
import { useMeterSpeed } from "./use-meter-speed.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { Popover } from "@base-ui/react/popover";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, ReactNode, RefObject, SetStateAction } from "react";
import type { LocalizedView } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { FloatingPanel } from "../../components/ui/FloatingPanel.js";
import { formatTurnDuration } from "./turn-timing.js";

function tokens(value: number | undefined, language: string) {
  return value === undefined ? "—" : value.toLocaleString(language);
}

function compactTokens(value: number, language: string) {
  const compact = (count: number, suffix: string) =>
    `${(count / (suffix === "M" ? 1_000_000 : 1_000)).toLocaleString(language, { maximumFractionDigits: 1 })}${suffix}`;
  if (value >= 1_000_000) return compact(value, "M");
  if (value >= 1_000) return compact(value, "K");
  return value.toLocaleString(language);
}

function MetricRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="conversation-metric-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function CategoryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="conversation-metric-category">
      <span className="conversation-metric-swatch" aria-hidden="true" />
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

type MetricPanelId = "tokens" | "context" | "session";

function MetricPopover({
  id,
  label,
  icon,
  value,
  openPanel,
  setOpenPanel,
  container,
  className,
  children,
}: {
  id: MetricPanelId;
  label: string;
  icon: ReactNode;
  value: string;
  openPanel: MetricPanelId | null;
  setOpenPanel: Dispatch<SetStateAction<MetricPanelId | null>>;
  container: RefObject<HTMLDivElement | null>;
  className: string;
  children: ReactNode;
}) {
  const open = openPanel === id;
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) =>
        setOpenPanel((current) => (next ? id : current === id ? null : current))
      }
    >
      <Popover.Trigger
        type="button"
        className="conversation-metric-trigger"
        data-panel={id}
        aria-label={`${label} · ${value}`}
        title={`${label} · ${value}`}
      >
        {icon}
        <span className="conversation-metric-value">{value}</span>
      </Popover.Trigger>
      {open && (
        <FloatingPanel
          container={container}
          className={`conversation-metric-popover ${className}`}
          label={label}
          side="top"
          align="end"
        >
          {children}
        </FloatingPanel>
      )}
    </Popover.Root>
  );
}

export function ConversationMetrics({
  conversation,
  providers,
  ready,
  t,
  language,
}: LocalizedView & {
  conversation: ConversationUiState;
  providers?: ProviderSettings;
  ready: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const [openPanel, setOpenPanel] = useState<MetricPanelId | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const main = currentInstance(conversation, ready);
  const activeTurnId = main?.turn;
  const meter = main?.role === "main" ? conversation.meter : undefined;
  const tools =
    main?.role === "main"
      ? conversation.activities.flatMap((a) =>
          a.execution && a.execution.turnId === activeTurnId
            ? [a.execution]
            : [],
        )
      : [];
  const hasActiveTool = tools.some((e) => e.tool.status === "running");
  const sampling = hasActiveTool ? undefined : meter?.sampling;
  const rate = useMeterSpeed(sampling, now);
  useEffect(() => {
    if (!main?.key) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [main?.key]);
  if (
    !main &&
    !conversation.turnCount &&
    !conversation.turnTimings.length &&
    !conversation.turnUsages.length
  )
    return null;
  const usage = activeTotals(main, meter?.baseline, sampling?.provisional);
  const details = main
    ? instanceContext(main, providers, sampling?.provisional)
    : undefined;
  const context = details?.reading;
  const input = details?.input;
  const limit = details?.limit?.window;
  const contextReading =
    input !== undefined
      ? `${compactTokens(input, language)} / ${limit ? compactTokens(limit, language) : "—"}`
      : t(
          main?.compacted
            ? "meterCompacted"
            : activeTurnId
              ? "turnUsagePending"
              : "turnUsageWindowUnavailable",
        );
  const cacheRate =
    usage?.input && usage?.cachedInput !== undefined
      ? Math.round((usage?.cachedInput / usage?.input) * 1000) / 10
      : undefined;
  const started = main ? Date.parse(main.start) : undefined;
  const turnDuration =
    started !== undefined && now >= started ? now - started : undefined;
  const totalToolDuration = tools.reduce((total, e) => {
    if (!e.startedAt || (!e.endedAt && e.tool.status !== "running"))
      return total;
    const elapsed =
      (e.endedAt ? Date.parse(e.endedAt) : now) - Date.parse(e.startedAt);
    return elapsed >= 0 ? total + elapsed : total;
  }, 0);
  const firstResponse =
    started !== undefined &&
    meter?.firstAnswerAt !== undefined &&
    meter.firstAnswerAt >= started
      ? meter.firstAnswerAt - started
      : undefined;
  const unavailable = t("conversationMetricsNotReported");
  const responseTime =
    firstResponse === undefined
      ? t(main ? "turnUsagePending" : "turnUsageUnavailable")
      : `${(firstResponse / 1000).toLocaleString(language, { maximumFractionDigits: 1 })} ${t("conversationMetricsSeconds")}`;
  const speed =
    rate === undefined
      ? "—"
      : `≈${rate.toLocaleString(language, { maximumFractionDigits: 1 })}${t("conversationMetricsTokensPerSecond")}`;
  const tokenValue =
    usage?.total === undefined
      ? "—"
      : `${compactTokens(usage?.total, language)} ${t("conversationMetricsTokenUnit")}${usage?.partial ? "*" : ""}`;
  const contextValue = context
    ? `${context.percent}%`
    : input !== undefined
      ? `${compactTokens(input, language)} ${t("conversationMetricsTokenUnit")}`
      : "—";
  return (
    <div
      className="conversation-metric-triggers"
      ref={container}
      role="group"
      aria-label={t("conversationMetrics")}
    >
      <MetricPopover
        id="session"
        label={t("conversationMetricsSession")}
        icon={<Icon name="gauge" size={18} />}
        value={speed}
        openPanel={openPanel}
        setOpenPanel={setOpenPanel}
        container={container}
        className="conversation-metric-popover-session"
      >
        <article className="conversation-metric-panel" data-panel="session">
          <header className="conversation-metric-heading">
            <span>
              <Icon name="gauge" size={18} />
              {t("conversationMetricsSession")}
            </span>
            <strong>
              {main
                ? t("meterToolCount").replace("{tools}", String(tools.length))
                : "—"}
            </strong>
          </header>
          <div className="conversation-metric-rows">
            <MetricRow
              label={t("conversationMetricsAgentTime")}
              value={
                turnDuration !== undefined
                  ? formatTurnDuration(turnDuration, language)
                  : unavailable
              }
            />
            <MetricRow
              label={t("conversationMetricsToolTime")}
              value={
                tools.length > 0
                  ? formatTurnDuration(totalToolDuration, language)
                  : unavailable
              }
            />
            <MetricRow
              label={t("conversationMetricsFirstResponse")}
              value={responseTime}
            />
            <MetricRow
              label={t("conversationMetricsOutputSpeed")}
              value={speed}
            />
            <MetricRow
              label={t("meterSource")}
              value={
                rate !== undefined
                  ? t("meterEstimated")
                  : main
                    ? t("turnUsagePending")
                    : unavailable
              }
            />
          </div>
        </article>
      </MetricPopover>

      <MetricPopover
        id="tokens"
        label={t("conversationMetricsTokens")}
        icon={<Icon name="database" size={18} />}
        value={tokenValue}
        openPanel={openPanel}
        setOpenPanel={setOpenPanel}
        container={container}
        className="conversation-metric-popover-tokens"
      >
        <article className="conversation-metric-panel" data-panel="tokens">
          <header className="conversation-metric-heading">
            <span>
              <Icon name="database" size={18} />
              {t("conversationMetricsTokens")}
            </span>
            <strong>
              {tokens(usage?.total, language)}{" "}
              {usage?.total === undefined
                ? ""
                : t("conversationMetricsTokenUnit")}
            </strong>
          </header>
          <div className="conversation-metric-rows">
            <MetricRow
              label={t("conversationMetricsCacheHit")}
              value={cacheRate === undefined ? unavailable : `${cacheRate}%`}
            />
            <MetricRow
              label={t("conversationMetricsUncachedInput")}
              value={tokens(usage?.uncachedInput, language)}
            />
            <MetricRow
              label={t("conversationMetricsCachedInput")}
              value={tokens(usage?.cachedInput, language)}
            />
            <MetricRow
              label={t("turnUsageOutput")}
              value={tokens(usage?.output, language)}
            />
            {usage?.reasoning !== undefined && (
              <MetricRow
                label={t("meterReasoning")}
                value={tokens(usage?.reasoning, language)}
              />
            )}
          </div>
          {usage?.partial && <small>{t("meterPartial")}</small>}
          {sampling?.provisional && <small>{t("meterProvisional")}</small>}
        </article>
      </MetricPopover>

      <MetricPopover
        id="context"
        label={t("conversationMetricsContext")}
        value={contextValue}
        icon={
          <svg
            className="conversation-metric-context-icon"
            width="28"
            height="28"
            viewBox="0 0 28 28"
            aria-hidden="true"
          >
            <circle
              className="conversation-metric-context-track"
              cx="14"
              cy="14"
              r="10"
            />
            {context && (
              <circle
                className="conversation-metric-context-value"
                cx="14"
                cy="14"
                r="10"
                strokeDasharray={`${2 * Math.PI * 10}`}
                strokeDashoffset={`${2 * Math.PI * 10 * (1 - context.percent / 100)}`}
              />
            )}
          </svg>
        }
        openPanel={openPanel}
        setOpenPanel={setOpenPanel}
        container={container}
        className="conversation-metric-popover-context"
      >
        <article className="conversation-metric-panel" data-panel="context">
          <header className="conversation-metric-heading">
            <span>{t("conversationMetricsContext")}</span>
            <strong>
              {context
                ? `${context.percent}% · ${contextReading}`
                : contextReading}
            </strong>
          </header>
          {context ? (
            <div
              className="conversation-metric-track"
              role="progressbar"
              aria-label={t("conversationMetricsContext")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={context.percent}
            >
              <span style={{ width: `${context.percent}%` }} />
            </div>
          ) : (
            <div
              className="conversation-metric-track is-empty"
              aria-hidden="true"
            />
          )}
          <div className="conversation-metric-rows">
            <CategoryRow
              label={t("meterInput")}
              value={tokens(input, language)}
            />
            <CategoryRow
              label={t("meterRemaining")}
              value={tokens(context?.remaining, language)}
            />
            <CategoryRow
              label={t("meterLimitSource")}
              value={details?.limit ? t(details.limit.source) : unavailable}
            />
          </div>
        </article>
      </MetricPopover>
    </div>
  );
}
