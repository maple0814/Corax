import { Icon } from "../../components/Icon.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import type { LocalizedView } from "../../app/workbench.js";
import type { ConversationActivity } from "../../app/conversation-state.js";
import { ActivityEntry } from "../activity/ActivityEntry.js";
import type { Density } from "../desk/use-desk.js";

export function conversationActivityMode(
  density: Density,
): "summary" | "individual" {
  return density === "brief" ? "summary" : "individual";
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
  const { running, failed, declined, unknown } =
    conversationActivityStatusCounts(activities);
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
      : singleTool.kind === "file"
        ? t("activityFiles")
        : singleTool.kind === "computer_use" && singleTool.appName
          ? t("computerUseApp").replace("{name}", singleTool.appName)
          : t(
              singleTool.kind === "computer_use"
                ? "computerUseActivity"
                : "agentToolActivity",
            )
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
        ...(declined
          ? [t("toolCallsDeclined").replace("{count}", String(declined))]
          : []),
        ...(unknown ? [t("turnStateUnknown")] : []),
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
