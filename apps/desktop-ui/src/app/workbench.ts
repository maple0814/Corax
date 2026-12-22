import type { Language, TranslationKey } from "../i18n/index.js";
import type { RunnerState } from "../runner/client.js";
import type { ConversationUiState } from "./conversation-state.js";

export type Theme = "system" | "light" | "dark";
export type Text = (key: TranslationKey) => string;
export type Localized = { t: Text };
export type LocalizedView = Localized & { language: Language };
export type Preferences = LocalizedView & {
  theme: Theme;
  setLanguage: (value: Language) => void;
  setTheme: (value: Theme) => void;
};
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
