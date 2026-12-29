import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { useTimestamp } from "../preferences/runtime.js";
import type { ReactElement } from "react";
import type { ConversationActivity } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";

const actions = {
  add: "activityAdd",
  update: "activityUpdate",
  delete: "activityDelete",
  move: "activityMove",
} as const;

export function ActivityEntry({
  activity,
  t,
  expanded,
  placement = "drawer",
}: LocalizedView & {
  activity: ConversationActivity;
  expanded?: boolean;
  placement?: "drawer" | "conversation";
}): ReactElement {
  const timestamp = useTimestamp();
  const { execution, occurredAt, detail, label } = activity;
  const tool = execution?.tool;
  const heading = (
    <>
      <strong>{t(label)}</strong>
      {detail && <small>{t(detail)}</small>}
      {tool?.kind === "command" && tool.exitCode !== null && (
        <small>
          {t("activityExit").replace("{code}", String(tool.exitCode))}
        </small>
      )}
      {((tool && "truncated" in tool && tool.truncated) ||
        execution?.truncated) && <small>{t("activityTruncated")}</small>}
    </>
  );
  return (
    <div
      className={`activity-entry ${placement === "conversation" ? "activity-entry-conversation" : ""}`}
      data-status={detail === "turnStateUnknown" ? "unknown" : tool?.status}
      role={placement === "conversation" ? "listitem" : undefined}
    >
      <span className="activity-entry-dot" />
      <div>
        {tool && execution ? (
          <Disclosure
            className="execution-preview"
            data-kind={tool.kind}
            open={expanded}
            data-reading={activity.id}
          >
            <DisclosureTitle>{heading}</DisclosureTitle>
            {tool.kind === "command" ? (
              <>
                <pre>{tool.command}</pre>
                {execution.output && (
                  <pre
                    className="execution-output"
                    aria-label={t("activityOutput")}
                  >
                    {execution.output}
                  </pre>
                )}
              </>
            ) : tool.kind === "file" ? (
              tool.changes.map(({ path, operation }, index) => (
                <div
                  className="execution-change"
                  key={`${path}:${operation}:${index}`}
                >
                  <small>{t(actions[operation])}</small>
                  <code>{path ?? t("activityHiddenPath")}</code>
                </div>
              ))
            ) : (
              <p>
                {tool.kind === "computer_use" && tool.appName
                  ? t("computerUseApp").replace("{name}", tool.appName)
                  : t("agentToolActivity")}
              </p>
            )}
          </Disclosure>
        ) : (
          heading
        )}
        <time dateTime={occurredAt}>{timestamp(occurredAt)}</time>
      </div>
    </div>
  );
}
