import type { Language, TranslationKey } from "../i18n/index.js";
import type { RunnerState } from "../runner/client.js";
import type { ConversationUiState } from "./conversation-state.js";

export type SettingsSection =
  | "project"
  | "general"
  | "conversation"
  | "notifications"
  | "studio"
  | "monitor"
  | "appearance"
  | "keybindings"
  | "storage"
  | "providers"
  | "agents"
  | "channels"
  | "roles"
  | "orchestration"
  | "memory"
  | import("../features/extensions/categories.js").ExtensionPage
  | "history"
  | "about";
export type WorkPanel =
  | "overview"
  | "diff"
  | "plans"
  | "trajectory"
  | "implementation"
  | "agents"
  | "workflow"
  | "activity"
  | "context"
  | "evidence";
export type PaneSide = "left" | "right";
export const paneSizes = {
  left: { initial: 252, min: 228, max: 460 },
  right: { initial: 384, min: 268, max: 680 },
};

// Match the workspace container query. The floating drawer leaves a strip
// of the conversation visible; a docked inspector keeps room for typing.
export function paneBounds(side: PaneSide, available: number) {
  const size = paneSizes[side];
  const reserved = side === "right" && available <= 850 ? 44 : 460;
  const max = Math.max(size.min, Math.min(size.max, available - reserved));
  return { ...size, max };
}

export type Text = (key: TranslationKey) => string;
export type Localized = { t: Text };
export type LocalizedView = Localized & { language: Language };
export type Workspace = {
  path: string;
  name: string;
  version?: string;
  gitBranch?: string;
};
export type Connection = {
  tone: "ready" | "working" | "connecting" | "error";
  label: TranslationKey;
  detail: TranslationKey;
};

export function workspaceInfo(
  path: string,
  version?: string,
  gitBranch?: string,
): Workspace {
  const name = path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
  return {
    path,
    name,
    version: version === "unknown" ? undefined : version,
    gitBranch,
  };
}

export function connectionInfo(
  runner: RunnerState,
  { turnStatus, sessionCreationUnknown }: ConversationUiState,
): Connection {
  if (runner === "connecting")
    return {
      tone: "connecting",
      label: "connecting",
      detail: "startingLocalBridge",
    };
  if (runner !== "ready")
    return {
      tone: "error",
      label: runner === "error" ? "attention" : "offline",
      detail: "localBridgeUnavailable",
    };
  const detail = "localBridgeConnected";
  if (sessionCreationUnknown || turnStatus === "start_unknown")
    return { tone: "error", label: "turnStateUnknown", detail };
  switch (turnStatus) {
    case "starting":
      return { tone: "working", label: "startingTurn", detail };
    case "running":
      return { tone: "working", label: "working", detail };
    case "interrupt_requested":
      return { tone: "working", label: "stopRequested", detail };
    case "interrupted":
      return { tone: "ready", label: "turnStopped", detail };
    case "completed":
      return { tone: "ready", label: "turnComplete", detail };
    case "failed":
      return { tone: "error", label: "executionError", detail };
    case "idle":
      return { tone: "ready", label: "ready", detail };
  }
}
