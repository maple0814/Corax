import type { UserInputAnswers, UserInputQuestion } from "@corax/protocol";

export type UserInputDraft = {
  selected: Record<string, string>;
  custom: Record<string, string>;
  usingOther: Record<string, boolean>;
};

export const USER_INPUT_OPTION_ADVANCE_DELAY_MS = 200;

export function buildUserInputAnswers(
  questions: UserInputQuestion[],
  draft: UserInputDraft,
): UserInputAnswers | undefined {
  const answers: UserInputAnswers = {};
  for (const question of questions) {
    const answer =
      question.options.length === 0 || draft.usingOther[question.id]
        ? draft.custom[question.id]?.trim()
        : draft.selected[question.id]?.trim();
    if (!answer) return;
    answers[question.id] = [answer];
  }
  return answers;
}

export function autoAdvanceAfterOption(question: UserInputQuestion): boolean {
  return question.options.length > 0;
}
