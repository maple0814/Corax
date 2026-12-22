import { useState, type ReactElement } from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import type { LocalizedView } from "../app/workbench.js";
import { HistoryDetails } from "./HistoryDetails.js";
import { Icon } from "./Icon.js";

type Props = LocalizedView & { conversation: ConversationUiState };

const activeTurnStatuses = new Set([
  "starting",
  "running",
  "interrupt_requested",
  "start_unknown",
]);

export function ActivityDrawer({
  t,
  language,
  conversation,
}: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const active = activeTurnStatuses.has(conversation.turnStatus);
  const label = open ? t("closeActivity") : t("activity");
  return (
    <section
      className={`activity-drawer ${open ? "is-open" : ""} ${active ? "is-active" : ""}`}
      aria-label={t("activity")}
    >
      <button
        className="activity-drawer-toggle"
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="codex-activity-drawer"
        aria-label={label}
        title={label}
      >
        <span className="activity-toggle-icon">
          <Icon name="activity" size={18} />
        </span>
        <span className="activity-toggle-count">
          {conversation.activities.length.toString().padStart(2, "0")}
        </span>
      </button>
      <div
        className="activity-drawer-body activity-list"
        id="codex-activity-drawer"
        role="dialog"
        aria-label={t("activity")}
        aria-hidden={!open}
      >
        <div className="activity-drawer-heading">
          <div>
            <strong>{t("activity")}</strong>
            <small>{active ? t("working") : t("ready")}</small>
          </div>
          <button
            type="button"
            className="activity-drawer-close"
            onClick={() => setOpen(false)}
            aria-label={t("close")}
            title={t("close")}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
        {conversation.sessionId && (
          <HistoryDetails
            key={conversation.sessionId}
            conversation={conversation}
            t={t}
            language={language}
          />
        )}
        {conversation.activities.length === 0 ? (
          <div className="activity-empty">
            <Icon name="activity" size={17} />
            <span>{t("activityEmpty")}</span>
          </div>
        ) : (
          conversation.activities.map((activity) => (
            <div className="activity-entry" key={activity.id}>
              <span className="activity-entry-dot" />
              <div>
                <strong>{t(activity.label)}</strong>
                {activity.detail && <small>{t(activity.detail)}</small>}
                <time dateTime={activity.occurredAt}>
                  {new Intl.DateTimeFormat(language, {
                    hour: "2-digit",
                    minute: "2-digit",
                  }).format(new Date(activity.occurredAt))}
                </time>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
