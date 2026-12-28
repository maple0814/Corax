import { Icon } from "../../components/Icon.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import type { LocalizedView } from "../../app/workbench.js";
import type { ConversationActivity } from "../../app/conversation-state.js";
import { ActivityEntry } from "../activity/ActivityEntry.js";

export function ConversationWorkGroup({
  activities,
  t,
  language,
}: LocalizedView & {
  activities: readonly ConversationActivity[];
}) {
  const running = activities.filter(
    (activity) => activity.execution?.tool.status === "running",
  ).length;
  const failed = activities.filter(
    (activity) =>
      activity.execution?.tool.status === "failed" ||
      activity.execution?.tool.status === "declined",
  ).length;
  const unknown = activities.some(
    (activity) => activity.detail === "turnStateUnknown",
  );
  const single = activities.length === 1 ? activities[0] : undefined;
  const singleTool = single?.execution?.tool;
  const singleStatus = singleTool
    ? t(
        single.detail === "turnStateUnknown"
          ? "turnStateUnknown"
          : singleTool.status === "running"
            ? "activityRunning"
            : singleTool.status === "failed"
              ? "activityFailed"
              : singleTool.status === "declined"
                ? "activityDeclined"
                : "activityCompleted",
      )
    : undefined;
  const singleSummary = singleTool
    ? singleTool.kind === "command"
      ? singleTool.command
      : t("activityFiles")
    : "";
  const summary = single
    ? [singleStatus, singleSummary].filter(Boolean).join(" · ")
    : [
        t("toolCallsCount").replace("{count}", String(activities.length)),
        ...(running
          ? [t("toolCallsRunning").replace("{count}", String(running))]
          : []),
        ...(failed
          ? [t("toolCallsFailed").replace("{count}", String(failed))]
          : []),
        ...(unknown ? [t("turnStateUnknown")] : []),
      ].join(" · ");
  const status = failed
    ? "failed"
    : unknown
      ? "unknown"
      : running
        ? "running"
        : "completed";

  return (
    <section className="conversation-work-group" data-status={status}>
      <Disclosure className="conversation-work-disclosure" open={false}>
        <DisclosureTitle
          aria-label={`${t(single?.label ?? "toolCalls")} · ${summary}`}
        >
          <Icon name="right" size={13} />
          <strong>{t(single?.label ?? "toolCalls")}</strong>
          <small>{summary}</small>
        </DisclosureTitle>
        <div
          className="conversation-tool-activities"
          role="list"
          aria-label={t("toolCalls")}
        >
          {activities.map((activity) => (
            <ActivityEntry
              key={activity.id}
              activity={activity}
              t={t}
              language={language}
              placement="conversation"
            />
          ))}
        </div>
      </Disclosure>
    </section>
  );
}
