import type {
  Anchor,
  ContextReference,
  Editor,
  AgentProfile,
  ModelOption,
  ProviderSettings,
  TaskType,
} from "@corax/protocol";
import type { Localized, Text } from "../../app/workbench.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { CallDesk } from "../composer/desk-client.js";
import type { MemoryApi } from "../memory/MemoryInspector.js";
export const pages = [
  "terminal",
  "library",
  "transfer",
  "tasks",
  "models",
  "usage",
  "extensions",
] as const;
export type Page = (typeof pages)[number];
export type Target = {
  page: Page;
  source?: { anchor: Anchor; text: string };
  command?: string;
  file?: string;
  product?: string;
  line?: number;
};
export type Tools = Localized & {
  call: CallDesk;
  extension: import("../extensions/use-review-controls.js").ExtensionApi;
  root: string;
  conversation: ConversationUiState;
  memory: MemoryApi;
  existing: readonly ContextReference[];
  busy: boolean;
  recipient: string;
  controls: ReturnType<typeof import("./Studio.js").useStudio>;
  selected?: string;
  models: readonly ModelOption[];
  providers?: ProviderSettings;
  profiles: (AgentProfile | undefined)[];
  editor: Editor;
  setEditor: (e: Editor) => void;
  visit: (a: Anchor) => void;
  attach: (text: string, prompt?: string) => void;
  review: () => void;
  manage: (page: import("../extensions/categories.js").ExtensionPage) => void;
  draft: (text: string) => void;
};
export type StudioProps = Tools & {
  open: (target?: Target) => void;
  target: Target;
  fail: (k?: Parameters<Text>[0]) => void;
  launch: (task: TaskType) => void;
};
