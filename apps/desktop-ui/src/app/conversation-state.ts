import type { CoraxCommandResultEnvelope, CoraxEvent } from "@corax/protocol";
import type { TranslationKey } from "../i18n/index.js";

export type TurnUiStatus =
  | "idle"
  | "starting"
  | "running"
  | "interrupt_requested"
  | "start_unknown"
  | "completed"
  | "interrupted"
  | "failed";

export type ConversationMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  streaming?: boolean;
  delivery?: "failed" | "unknown";
};

export type ConversationActivity = {
  id: string;
  label: TranslationKey;
  detail?: TranslationKey;
  occurredAt: string;
};

export type ConversationUiState = {
  sessionId?: string;
  threadId?: string;
  turnId?: string;
  turnStatus: TurnUiStatus;
  sessionCreationUnknown: boolean;
  messages: ConversationMessage[];
  activities: ConversationActivity[];
  error?: TranslationKey;
  lastSequence: number;
  seenEventIds: string[];
  retiredSessionIds: string[];
  settledTurnIds: string[];
};

export type RunnerCommandType =
  "session.create" | "turn.send" | "turn.interrupt" | "session.close";

export type ConversationAction =
  | { type: "send_requested"; message: ConversationMessage }
  | { type: "runner_event"; event: CoraxEvent }
  | {
      type: "command_result";
      commandType: RunnerCommandType;
      result: CoraxCommandResultEnvelope;
    }
  | {
      type: "command_transport_failed";
      commandType: RunnerCommandType;
      message: TranslationKey;
    }
  | { type: "runner_changed" }
  | { type: "clear_error" }
  | { type: "reset" };

export const initialConversationState: ConversationUiState = {
  turnStatus: "idle",
  sessionCreationUnknown: false,
  messages: [],
  activities: [],
  lastSequence: 0,
  seenEventIds: [],
  retiredSessionIds: [],
  settledTurnIds: [],
};
