export const MAX_USER_INPUT_QUESTIONS = 8;
export const MAX_USER_INPUT_OPTIONS = 8;
export const MAX_USER_INPUT_ID_LENGTH = 128;
export const MAX_USER_INPUT_HEADER_LENGTH = 128;
export const MAX_USER_INPUT_QUESTION_LENGTH = 4_096;
export const MAX_USER_INPUT_OPTION_LENGTH = 256;
export const MAX_USER_INPUT_DESCRIPTION_LENGTH = 512;
export const MAX_USER_INPUT_ANSWER_LENGTH = 4_096;
export const MAX_USER_INPUT_ANSWERS_BYTES = 16 * 1024;

export type UserInputQuestion = {
  id: string;
  header: string;
  question: string;
  isOther: boolean;
  options: { label: string; description: string }[];
};

export type UserInputAnswers = Record<string, string[]>;

export type UserInputRequestedPayload = {
  inputId: string;
  status: "pending";
  questions: UserInputQuestion[];
};

export type UserInputResolvedPayload = {
  inputId: string;
  status: "answered" | "expired" | "failed";
  answers?: UserInputAnswers;
};

export type UserInputDeliveryPayload = {
  inputId: string;
  status: "sent" | "unknown";
};

export type UserInputEventPayload =
  | UserInputRequestedPayload
  | UserInputResolvedPayload
  | UserInputDeliveryPayload;

const encoder = new TextEncoder();

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedText(
  value: unknown,
  max: number,
  allowEmpty = false,
): value is string {
  return (
    typeof value === "string" &&
    value.length <= max &&
    (allowEmpty || value.trim().length > 0) &&
    !/\p{Cc}/u.test(value)
  );
}

function opaqueId(value: unknown): value is string {
  return boundedText(value, MAX_USER_INPUT_ID_LENGTH) && value.trim() === value;
}

export function isUserInputAnswers(value: unknown): value is UserInputAnswers {
  if (!record(value)) return false;
  const entries = Object.entries(value);
  if (entries.length < 1 || entries.length > MAX_USER_INPUT_QUESTIONS)
    return false;
  let bytes = 0;
  for (const [questionId, answers] of entries) {
    if (
      !opaqueId(questionId) ||
      !Array.isArray(answers) ||
      answers.length < 1 ||
      answers.length > MAX_USER_INPUT_OPTIONS
    )
      return false;
    const seen = new Set<string>();
    for (const answer of answers) {
      if (!boundedText(answer, MAX_USER_INPUT_ANSWER_LENGTH)) return false;
      if (seen.has(answer)) return false;
      seen.add(answer);
      bytes += encoder.encode(answer).byteLength;
    }
    if (bytes > MAX_USER_INPUT_ANSWERS_BYTES) return false;
  }
  return true;
}

function isQuestion(value: unknown): value is UserInputQuestion {
  if (
    !record(value) ||
    !opaqueId(value.id) ||
    !boundedText(value.header, MAX_USER_INPUT_HEADER_LENGTH) ||
    !boundedText(value.question, MAX_USER_INPUT_QUESTION_LENGTH) ||
    typeof value.isOther !== "boolean" ||
    !Array.isArray(value.options) ||
    value.options.length > MAX_USER_INPUT_OPTIONS
  )
    return false;
  const labels = new Set<string>();
  for (const option of value.options) {
    if (
      !record(option) ||
      !boundedText(option.label, MAX_USER_INPUT_OPTION_LENGTH) ||
      !boundedText(
        option.description,
        MAX_USER_INPUT_DESCRIPTION_LENGTH,
        true,
      ) ||
      labels.has(option.label)
    )
      return false;
    labels.add(option.label);
  }
  return Object.keys(value).every((key) =>
    ["id", "header", "question", "isOther", "options"].includes(key),
  );
}

export function isUserInputEventPayload(
  value: unknown,
  eventType:
    "user_input.requested" | "user_input.resolved" | "user_input.delivery",
): value is UserInputEventPayload {
  if (!record(value) || !opaqueId(value.inputId)) return false;
  if (eventType === "user_input.requested") {
    if (
      value.status !== "pending" ||
      !Array.isArray(value.questions) ||
      value.questions.length < 1 ||
      value.questions.length > MAX_USER_INPUT_QUESTIONS ||
      new Set(
        value.questions.map((question) =>
          record(question) ? question.id : undefined,
        ),
      ).size !== value.questions.length ||
      !value.questions.every(isQuestion)
    )
      return false;
    return Object.keys(value).every((key) =>
      ["inputId", "status", "questions"].includes(key),
    );
  }
  if (eventType === "user_input.resolved") {
    if (
      value.status !== "answered" &&
      value.status !== "expired" &&
      value.status !== "failed"
    )
      return false;
    if (value.status === "answered") {
      if (!isUserInputAnswers(value.answers)) return false;
    } else if (value.answers !== undefined) return false;
    return Object.keys(value).every((key) =>
      ["inputId", "status", "answers"].includes(key),
    );
  }
  return (
    (value.status === "sent" || value.status === "unknown") &&
    Object.keys(value).every((key) => ["inputId", "status"].includes(key))
  );
}
