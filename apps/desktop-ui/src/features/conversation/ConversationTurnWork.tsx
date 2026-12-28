import { useEffect, useState, type ReactNode } from "react";
import type { ConversationTurnTiming } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Icon } from "../../components/Icon.js";
import { formatTurnDuration, turnDurationMilliseconds } from "./turn-timing.js";

export function ConversationTurnWork({
  timing,
  active,
  children,
  t,
  language,
}: LocalizedView & {
  timing: ConversationTurnTiming;
  active: boolean;
  children: ReactNode;
}) {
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
  const statusLabel = active
    ? t("turnThinking")
    : failed
      ? t("turnWorkFailed")
      : interrupted
        ? t("turnWorkInterrupted")
        : completed
          ? ""
          : t("turnStateUnknown");

  return (
    <section className="conversation-turn-work" data-status={status}>
      <Disclosure
        className="conversation-turn-work-disclosure"
        open={!completed}
      >
        <DisclosureTitle
          className="conversation-turn-work-trigger"
          aria-label={[summary, statusLabel].filter(Boolean).join(" · ")}
        >
          <span className="conversation-turn-work-summary">{summary}</span>
          <span className="conversation-turn-work-chevron" aria-hidden="true">
            <Icon name="right" size={15} />
          </span>
          {statusLabel && (
            <span
              className="conversation-turn-work-status"
              role={active ? undefined : "status"}
            >
              {active && <Icon name="brain" size={16} />}
              {statusLabel}
            </span>
          )}
        </DisclosureTitle>
        <div
          className="conversation-turn-work-details"
          role="group"
          aria-label={t("turnWorkDetails")}
        >
          {children}
        </div>
      </Disclosure>
    </section>
  );
}
