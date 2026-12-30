import { Icon } from "../../components/Icon.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import type { LocalizedView } from "../../app/workbench.js";
import type { ConversationActivity } from "../../app/conversation-state.js";
import { ActivityEntry } from "../activity/ActivityEntry.js";
import type { Density } from "../desk/use-desk.js";

export function conversationActivityMode(
  density: Density,
): "summary" | "individual" {
  return density === "detailed" || density === "full"
    ? "individual"
    : "summary";
}

export function conversationActivityStatusCounts(
  activities: readonly ConversationActivity[],
) {
  return {
    running: activities.filter(
      (activity) =>
        activity.execution?.tool.status === "running" &&
        activity.detail !== "turnStateUnknown",
    ).length,
    failed: activities.filter(
      (activity) => activity.execution?.tool.status === "failed",
    ).length,
    declined: activities.filter(
      (activity) => activity.execution?.tool.status === "declined",
    ).length,
    unknown: activities.filter(
      (activity) => activity.detail === "turnStateUnknown",
    ).length,
    completed: activities.filter(
      (activity) =>
        activity.execution?.tool.status === "completed" &&
        activity.detail !== "turnStateUnknown",
    ).length,
  };
}

export function ConversationWorkGroup({
  activities,
  density = "standard",
  t,
  language,
}: LocalizedView & {
  activities: readonly ConversationActivity[];
  density?: Density;
}) {
  if (conversationActivityMode(density) === "individual") {
    return (
      <div
        className="conversation-activity-rows"
        data-density={density}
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
            expanded={density === "detailed" || density === "full"}
          />
        ))}
      </div>
    );
  }
  const { running, completed, failed, declined, unknown } =
    conversationActivityStatusCounts(activities);
  const commandsOnly = activities.every(
    (activity) => activity.execution?.tool.kind === "command",
  );
  const summary = [
    t(commandsOnly ? "toolCommandsCount" : "toolCallsCount").replace(
      "{count}",
      String(activities.length),
    ),
    ...(running
      ? [t("toolCallsRunning").replace("{count}", String(running))]
      : []),
    ...(completed
      ? [t("toolCallsCompleted").replace("{count}", String(completed))]
      : []),
    ...(failed
      ? [t("toolCallsFailed").replace("{count}", String(failed))]
      : []),
    ...(declined
      ? [t("toolCallsDeclined").replace("{count}", String(declined))]
      : []),
    ...(unknown
      ? [t("toolCallsUnknown").replace("{count}", String(unknown))]
      : []),
  ].join(" · ");
  const status = failed
    ? "failed"
    : declined
      ? "declined"
      : unknown
        ? "unknown"
        : running
          ? "running"
          : "completed";

  return (
    <section
      className="conversation-work-group"
      data-status={status}
      data-density={density}
    >
      <Disclosure className="conversation-work-disclosure" open={false}>
        <DisclosureTitle aria-label={`${t("toolCalls")} · ${summary}`}>
          <Icon name="right" size={13} />
          <strong>{t("toolCalls")}</strong>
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
              expanded
            />
          ))}
        </div>
      </Disclosure>
    </section>
  );
}
