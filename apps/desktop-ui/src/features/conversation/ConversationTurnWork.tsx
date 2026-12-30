import { useEffect, useState } from "react";
import type { ConversationTurnTiming } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import { formatTurnDuration, turnDurationMilliseconds } from "./turn-timing.js";
import type { TurnLiveActivity } from "./turn-live-activity.js";
import { TurnActivityLine } from "./TurnActivityLine.js";

export function ConversationTurnWork({
  timing,
  live,
  t,
  language,
}: LocalizedView & {
  timing: ConversationTurnTiming;
  live?: TurnLiveActivity;
}) {
  const active = live !== undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [active, timing.startedAt]);

  const milliseconds = turnDurationMilliseconds(timing, now, active);
  const duration =
    milliseconds === undefined
      ? undefined
      : formatTurnDuration(milliseconds, language);
  const completed = timing.outcome === "completed";
  const interrupted = timing.outcome === "interrupted";
  const failed = timing.outcome === "failed";
  const status = active
    ? "running"
    : failed
      ? "failed"
      : interrupted
        ? "interrupted"
        : completed
          ? "completed"
          : "unknown";
  const summary = duration
    ? t(active ? "turnWorkingDuration" : "turnWorkedDuration").replace(
        "{duration}",
        duration,
      )
    : t("turnStateUnknown");
  const statusLabel = failed
    ? t("turnWorkFailed")
    : interrupted
      ? t("turnWorkInterrupted")
      : undefined;
  const showLiveStatus =
    live?.kind === "thinking" ||
    live?.kind === "stopping" ||
    live?.kind === "approval" ||
    live?.kind === "input";
  const heading = (
    <>
      <span className="conversation-turn-work-summary">{summary}</span>
      {showLiveStatus && live && <TurnActivityLine live={live} t={t} />}
      {statusLabel && (
        <span className="conversation-turn-work-status" role="status">
          {statusLabel}
        </span>
      )}
    </>
  );

  return (
    <section className="conversation-turn-work" data-status={status}>
      <div className="conversation-turn-work-row">{heading}</div>
    </section>
  );
}
