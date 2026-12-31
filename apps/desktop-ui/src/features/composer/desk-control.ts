import type { SessionSummary } from "@corax/protocol";
import type { ConversationMessage } from "../../app/conversation-state.js";
import type { DeskHistory } from "./use-desk-history.js";
export type DeskControl = DeskHistory & {
  tools?: (target: import("../studio/types.js").Target) => void;
  bookmarks?: import("../bookmarks/use-bookmarks.js").Bookmarks;
  sessions: SessionSummary[];
  excerpt: (session: SessionSummary) => Promise<string>;
  fork: (
    message: ConversationMessage,
    mode: "branch" | "answer" | "edit",
  ) => Promise<void>;
  parent?: () => void;
  steer?: () => Promise<void>;
  review: (turn?: string, file?: string) => void;
  reviewGroup?: string;
};
