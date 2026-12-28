import {
  MAX_USER_INPUT_DESCRIPTION_LENGTH,
  MAX_USER_INPUT_HEADER_LENGTH,
  MAX_USER_INPUT_ID_LENGTH,
  MAX_USER_INPUT_OPTION_LENGTH,
  MAX_USER_INPUT_OPTIONS,
  MAX_USER_INPUT_QUESTION_LENGTH,
  MAX_USER_INPUT_QUESTIONS,
  isIdentifier,
  type UserInputAnswers,
  type UserInputQuestion,
} from "@corax/protocol";
import type { CodexServerRequest } from "../../codex/app-server.js";

export type DecodedUserInputRequest = {
  rpcId: number | string;
  threadId: string;
  turnId: string;
  itemId: string;
  questions: UserInputQuestion[];
};

export type UserInputDecodeResult =
  | { ok: true; value: DecodedUserInputRequest }
  | {
      ok: false;
      code:
        | "user_input_unsupported_method"
        | "user_input_invalid_request"
        | "user_input_binding_mismatch"
        | "user_input_secret_unsupported";
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= max &&
    !/\p{Cc}/u.test(value)
  );
}

function questionId(value: unknown): value is string {
  return text(value, MAX_USER_INPUT_ID_LENGTH) && value.trim() === value;
}

function decodeQuestions(value: unknown):
  | { ok: true; questions: UserInputQuestion[] }
  | {
      ok: false;
      code: "user_input_invalid_request" | "user_input_secret_unsupported";
    } {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > MAX_USER_INPUT_QUESTIONS
  )
    return { ok: false, code: "user_input_invalid_request" };
  const questions: UserInputQuestion[] = [];
  const ids = new Set<string>();
  for (const candidate of value) {
    if (!isRecord(candidate))
      return { ok: false, code: "user_input_invalid_request" };
    if (candidate.isSecret === true)
      return { ok: false, code: "user_input_secret_unsupported" };
    if (
      (candidate.isSecret !== undefined &&
        typeof candidate.isSecret !== "boolean") ||
      (candidate.isOther !== undefined &&
        typeof candidate.isOther !== "boolean") ||
      !questionId(candidate.id) ||
      ids.has(candidate.id) ||
      !text(candidate.header, MAX_USER_INPUT_HEADER_LENGTH) ||
      !text(candidate.question, MAX_USER_INPUT_QUESTION_LENGTH)
    )
      return { ok: false, code: "user_input_invalid_request" };
    ids.add(candidate.id);
    const optionsValue = candidate.options;
    if (
      optionsValue !== undefined &&
      optionsValue !== null &&
      (!Array.isArray(optionsValue) ||
        optionsValue.length > MAX_USER_INPUT_OPTIONS)
    )
      return { ok: false, code: "user_input_invalid_request" };
    const options: UserInputQuestion["options"] = [];
    const labels = new Set<string>();
    for (const rawOption of optionsValue ?? []) {
      if (
        !isRecord(rawOption) ||
        !text(rawOption.label, MAX_USER_INPUT_OPTION_LENGTH) ||
        (rawOption.description !== undefined &&
          (typeof rawOption.description !== "string" ||
            rawOption.description.length > MAX_USER_INPUT_DESCRIPTION_LENGTH ||
            /\p{Cc}/u.test(rawOption.description))) ||
        labels.has(rawOption.label)
      )
        return { ok: false, code: "user_input_invalid_request" };
      labels.add(rawOption.label);
      options.push({
        label: rawOption.label,
        description: rawOption.description ?? "",
      });
    }
    questions.push({
      id: candidate.id,
      header: candidate.header,
      question: candidate.question,
      isOther: candidate.isOther === true,
      options,
    });
  }
  return { ok: true, questions };
}

export function decodeUserInputRequest(
  request: CodexServerRequest,
  expected: { threadId: string; turnId: string },
): UserInputDecodeResult {
  if (request.method !== "item/tool/requestUserInput")
    return { ok: false, code: "user_input_unsupported_method" };
  if (
    (typeof request.id !== "number" && typeof request.id !== "string") ||
    (typeof request.id === "number" && !Number.isSafeInteger(request.id)) ||
    (typeof request.id === "string" &&
      (!request.id.trim() || request.id.length > MAX_USER_INPUT_ID_LENGTH))
  )
    return { ok: false, code: "user_input_invalid_request" };
  const params = request.params;
  if (
    !isRecord(params) ||
    !isIdentifier(params.threadId) ||
    !isIdentifier(params.turnId) ||
    !isIdentifier(params.itemId) ||
    typeof params.isBlocking !== "boolean"
  )
    return { ok: false, code: "user_input_invalid_request" };
  if (
    params.threadId !== expected.threadId ||
    params.turnId !== expected.turnId ||
    params.isBlocking !== true
  )
    return { ok: false, code: "user_input_binding_mismatch" };
  const decoded = decodeQuestions(params.questions);
  if (!decoded.ok) return decoded;
  return {
    ok: true,
    value: {
      rpcId: request.id,
      threadId: params.threadId,
      turnId: params.turnId,
      itemId: params.itemId,
      questions: decoded.questions,
    },
  };
}

export function validateUserInputAnswers(
  questions: UserInputQuestion[],
  answers: UserInputAnswers,
): boolean {
  if (Object.keys(answers).length !== questions.length) return false;
  for (const question of questions) {
    const selected = answers[question.id];
    if (!selected || selected.length !== 1) return false;
    const answer = selected[0];
    if (answer === undefined) return false;
    if (
      question.options.length > 0 &&
      question.options.some((option) => option.label === answer)
    )
      continue;
    if (question.options.length > 0 && !question.isOther) return false;
  }
  return Object.keys(answers).every((id) => questions.some((q) => q.id === id));
}
