import { routePrompt, delegationTarget } from "@corax/protocol";
import type { WorkPanel } from "../../app/workbench.js";

export function isCommandMenu(draft: string) {
  return draft.trim() === "/" || draft.trim() === "/corax";
}
export function commandBinding(mac: boolean) {
  return mac
    ? { name: "⌘⇧P", shortcut: "Meta+Shift+P" }
    : { name: "Ctrl+Shift+P", shortcut: "Control+Shift+P" };
}
export const panelActions = [
  "plans",
  "trajectory",
  "context",
  "evidence",
] as const;
export const views = {
  agents: ["agents", "panelAgents"],
  status: ["activity", "activity"],
  workflow: ["workflow", "panelFlow"],
  summary: ["implementation", "panelDiagram"],
} as const;
export const tasks = {
  orchestrate: "commandOrganize",
  delegate: "commandDelegate",
  parallel: "commandParallel",
} as const;
export function commandPanel(
  route: ReturnType<typeof routePrompt>,
): WorkPanel | undefined {
  return Object.hasOwn(views, route)
    ? views[route as keyof typeof views][0]
    : undefined;
}
// A menu can prefix prose but must never turn another command into a task.
export function taskBody(draft: string) {
  if (isCommandMenu(draft)) return "";
  if (
    draft.trimStart().startsWith("/") ||
    routePrompt(draft) !== "native" ||
    delegationTarget(draft) !== undefined
  )
    return;
  return draft;
}
