import {
  routePrompt,
  delegationTarget,
  type ProviderSettings,
} from "@corax/protocol";
import type { WorkPanel } from "../../app/workbench.js";
import { agentForModelRef } from "../providers/agent-identity.js";

const codexCommands = ["goal", "compact"] as const;
export type CodexMenu = { source: "native" | "api"; compact: boolean };

export function codexMenu(
  main: string | undefined,
  providers: ProviderSettings | undefined,
  canCompact = false,
): CodexMenu | undefined {
  if (main === undefined || main === "codex")
    return { source: "native", compact: canCompact };
  if (
    main.startsWith("remote:") &&
    agentForModelRef(main, providers) === "codex"
  )
    return { source: "api", compact: false };
}

export function commandMatches(query: string, native?: CodexMenu) {
  const allLocal = "corax".startsWith(query);
  const local = (name: string) => allLocal || name.startsWith(query);
  return {
    codex: native ? codexCommands.filter((name) => name.startsWith(query)) : [],
    corax: Object.entries(views).filter(([name]) => local(name)),
    stop: local("stop"),
    panels: !query || query === "corax",
  };
}

export function isCommandMenu(draft: string) {
  return commandMenuQuery(draft) !== undefined;
}
export function commandMenuQuery(
  draft: string,
  includeCodex = true,
): string | undefined {
  const query = /^\s*\/([a-zA-Z0-9_-]*)$/.exec(draft)?.[1]?.toLowerCase();
  if (query === undefined) return;
  const commands = [
    "corax",
    ...Object.keys(views),
    "stop",
    ...(includeCodex ? codexCommands : []),
  ];
  return commands.some((command) => command.startsWith(query))
    ? query
    : undefined;
}

export function composerCommands(
  draft: string,
  main: string | undefined,
  providers?: ProviderSettings,
  canCompact?: boolean,
) {
  const native = codexMenu(main, providers, canCompact);
  const query = commandMenuQuery(draft, !!native);
  // Never send a partial suggestion as a model prompt. Complete commands
  // still pass the ordinary capability and recipient checks.
  const prefix =
    query !== undefined &&
    !codexCommands.some((name) => draft.trim() === `/${name}`);
  return { native, query, prefix };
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
