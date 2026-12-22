import { useState, type ReactElement } from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import type { Localized } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = Localized & {
  language: "zh-CN" | "en-US";
  conversation: ConversationUiState;
};
export function ActivityDrawer({
  t,
  language,
  conversation,
}: Props): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <section
      className={`activity-drawer ${open ? "is-open" : ""}`}
      aria-label={t("activity")}
    >
      <button
        className="activity-drawer-toggle"
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <span className="activity-toggle-icon">
          <Icon name="activity" size={16} />
        </span>
        <span>{t("activity")}</span>
        <span className="activity-toggle-count">
          {conversation.activities.length.toString().padStart(2, "0")}
        </span>
        <Icon name={open ? "chevron" : "right"} size={14} />
      </button>
      <div className="activity-drawer-body activity-list">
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
                <small>{t(activity.detail)}</small>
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
