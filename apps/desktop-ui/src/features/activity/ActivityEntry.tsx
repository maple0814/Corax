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
  language,
}: LocalizedView & { activity: ConversationActivity }): ReactElement {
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
      {(tool?.truncated || execution?.truncated) && (
        <small>{t("activityTruncated")}</small>
      )}
    </>
  );
  return (
    <div className="activity-entry" data-status={tool?.status}>
      <span className="activity-entry-dot" />
      <div>
        {tool && execution ? (
          <details className="execution-preview" data-kind={tool.kind}>
            <summary>{heading}</summary>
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
            ) : (
              tool.changes.map(({ path, operation }, index) => (
                <div
                  className="execution-change"
                  key={`${path}:${operation}:${index}`}
                >
                  <small>{t(actions[operation])}</small>
                  <code>{path ?? t("activityHiddenPath")}</code>
                </div>
              ))
            )}
          </details>
        ) : (
          heading
        )}
        <time dateTime={occurredAt}>
          {new Intl.DateTimeFormat(language, {
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(occurredAt))}
        </time>
      </div>
    </div>
  );
}
