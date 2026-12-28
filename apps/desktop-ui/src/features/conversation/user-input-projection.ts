import {
  MAX_USER_INPUT_QUESTIONS,
  isUserInputEventPayload,
  type CoraxEvent,
  type UserInputAnswers,
  type UserInputDeliveryPayload,
  type UserInputQuestion,
  type UserInputRequestedPayload,
  type UserInputResolvedPayload,
} from "@corax/protocol";
import type {
  ConversationUiState,
  ConversationUserInput,
} from "../../app/conversation-state.js";

function matchesConversation(state: ConversationUiState, event: CoraxEvent) {
  return (
    !!event.threadId &&
    !!event.turnId &&
    !!event.itemId &&
    state.sessionId === event.sessionId &&
    state.threadId === event.threadId
  );
}

export function projectUserInput(
  state: ConversationUiState,
  event: CoraxEvent,
): ConversationUiState {
  if (
    !matchesConversation(state, event) ||
    (event.type !== "user_input.requested" &&
      event.type !== "user_input.resolved" &&
      event.type !== "user_input.delivery") ||
    !isUserInputEventPayload(event.payload, event.type)
  )
    return state;
  const { inputId } = event.payload;
  const existing = state.userInputs.find((input) => input.inputId === inputId);
  if (event.type === "user_input.requested") {
    const payload = event.payload as UserInputRequestedPayload;
    const sameTurnCount = state.userInputs.filter(
      (input) => input.turnId === event.turnId,
    ).length;
    if (
      existing ||
      event.turnId !== state.turnId ||
      state.settledTurnIds.includes(event.turnId!) ||
      sameTurnCount >= MAX_USER_INPUT_QUESTIONS * 4
    )
      return state;
    const input: ConversationUserInput = {
      inputId,
      turnId: event.turnId!,
      itemId: event.itemId!,
      questions: payload.questions,
      status: "pending",
    };
    return {
      ...state,
      userInputs: [input, ...state.userInputs].slice(0, 32),
    };
  }
  if (
    !existing ||
    existing.turnId !== event.turnId ||
    existing.itemId !== event.itemId
  )
    return state;
  if (event.type === "user_input.resolved") {
    const payload = event.payload as UserInputResolvedPayload;
    if (existing.status !== "pending") return state;
    return {
      ...state,
      userInputs: state.userInputs.map((input) =>
        input !== existing
          ? input
          : {
              ...input,
              status: payload.status,
              ...(payload.status === "answered"
                ? {
                    answers: payload.answers as UserInputAnswers,
                    delivery: "pending" as const,
                  }
                : { answers: undefined, delivery: undefined }),
            },
      ),
    };
  }
  const payload = event.payload as UserInputDeliveryPayload;
  if (existing.status !== "answered") return state;
  return {
    ...state,
    userInputs: state.userInputs.map((input) =>
      input !== existing ? input : { ...input, delivery: payload.status },
    ),
  };
}

export function closeUserInputs(
  state: ConversationUiState,
  turnId?: string,
): ConversationUserInput[] {
  return state.userInputs.map((input) => {
    if (turnId && input.turnId !== turnId) return input;
    if (input.status === "pending")
      return { ...input, status: "expired" as const };
    if (input.status === "answered" && input.delivery === "pending")
      return { ...input, delivery: "unknown" as const };
    return input;
  });
}

export function activeUserInput(
  inputs: ConversationUserInput[],
  turnId?: string,
): ConversationUserInput | undefined {
  if (!turnId) return;
  return inputs.find(
    (input) =>
      input.turnId === turnId &&
      (input.status === "pending" ||
        input.status === "answered" ||
        input.status === "expired" ||
        input.status === "failed"),
  );
}

export function visibleUserInput(
  state: Pick<
    ConversationUiState,
    | "userInputs"
    | "turnId"
    | "turnStatus"
    | "settledTurnIds"
    | "historyReadOnly"
  >,
): ConversationUserInput | undefined {
  if (state.turnId) return activeUserInput(state.userInputs, state.turnId);

  const endedTurn =
    state.turnStatus === "completed" ||
    state.turnStatus === "interrupted" ||
    state.turnStatus === "failed"
      ? state.settledTurnIds.at(-1)
      : undefined;
  if (endedTurn) {
    const endedInput = activeUserInput(state.userInputs, endedTurn);
    if (endedInput) return endedInput;
  }

  if (state.historyReadOnly)
    return state.userInputs.find((input) => input.status !== "pending");
  return undefined;
}

export function answersReady(
  questions: UserInputQuestion[],
  answers: UserInputAnswers,
): boolean {
  return questions.every((question) => {
    const answer = answers[question.id];
    return !!answer?.length && answer.every((value) => value.trim().length > 0);
  });
}
