import type { Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import type { TurnLiveActivity } from "./turn-live-activity.js";

const toolPresentation = {
  command: ["terminal", "turnRunningCommand", "approvalCommandText"],
  file: ["changes", "turnEditingFiles", "activityFiles"],
  mcp_tool: ["activity", "turnUsingTool", "agentToolActivity"],
  computer_use: ["computer", "turnUsingComputer", "computerUseActivity"],
} as const;

const toolResult = {
  running: "activityRunning",
  failed: "activityFailed",
  completed: "activityCompleted",
  declined: "activityDeclined",
} as const;

function preview(text: string) {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > 140 ? `${line.slice(0, 140)}…` : line;
}

export function TurnActivityLine({
  live,
  t,
}: Localized & { live: TurnLiveActivity }) {
  if (live.kind === "answer") return null;
  if (live.kind === "tool") {
    const { tool, running, unknown } = live;
    const [icon, action, name] = toolPresentation[tool.kind];
    const target =
      tool.kind === "command"
        ? tool.command
        : tool.kind === "file"
          ? tool.changes[0]?.path
          : tool.kind === "computer_use"
            ? tool.appName
            : undefined;
    const status = unknown ? "turnStateUnknown" : toolResult[tool.status];
    return (
      <span
        className="conversation-turn-work-status"
        data-activity={unknown ? "unknown" : tool.status}
      >
        <Icon name={icon} size={16} />
        <span className="turn-action">
          {running ? t(action) : `${t(name)} · ${t(status)}`}
        </span>
        {target && (
          <span className="turn-target" dir="auto">
            {preview(target)}
          </span>
        )}
        {running > 1 && (
          <span className="turn-parallel">
            {t("toolCallsRunning").replace("{count}", String(running))}
          </span>
        )}
      </span>
    );
  }
  if (live.kind === "progress") {
    return (
      <span className="conversation-turn-work-status" data-activity="progress">
        <Icon name="brain" size={16} />
        <span dir="auto">
          {t("agentProgress")} · {preview(live.progress.text)}
        </span>
      </span>
    );
  }
  const icon =
    live.kind === "approval"
      ? "shield"
      : live.kind === "input"
        ? "chat"
        : live.kind === "stopping"
          ? "clock"
          : "brain";
  const label =
    live.kind === "approval"
      ? t(live.label)
      : live.kind === "input"
        ? t(live.label)
        : live.kind === "stopping"
          ? t("turnStopping")
          : t("turnThinking");
  return (
    <span className="conversation-turn-work-status" data-activity={live.kind}>
      <Icon name={icon} size={16} />
      <span dir="auto">{label}</span>
    </span>
  );
}
