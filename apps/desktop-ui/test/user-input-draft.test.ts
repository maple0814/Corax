import assert from "node:assert/strict";
import test from "node:test";
import type { UserInputQuestion } from "@corax/protocol";
import {
  autoAdvanceAfterOption,
  buildUserInputAnswers,
  USER_INPUT_OPTION_ADVANCE_DELAY_MS,
} from "../src/features/conversation/user-input-draft.js";

const questions: UserInputQuestion[] = [
  {
    id: "approach",
    header: "Approach",
    question: "Which approach should I use?",
    isOther: true,
    options: [
      { label: "A", description: "Keep the existing API" },
      { label: "B", description: "Replace the API" },
    ],
  },
  {
    id: "details",
    header: "Details",
    question: "Any extra direction?",
    isOther: false,
    options: [],
  },
];

test("native option picks auto-advance after a short confirmation delay", () => {
  assert.equal(autoAdvanceAfterOption(questions[0]!), true);
  assert.equal(autoAdvanceAfterOption(questions[1]!), false);
  assert.equal(USER_INPUT_OPTION_ADVANCE_DELAY_MS, 200);
});

test("answers stay keyed to each question and free text must be non-empty", () => {
  const draft = {
    selected: { approach: "B" },
    custom: { details: "Keep the migration reversible" },
    usingOther: { approach: false },
  };
  assert.deepEqual(buildUserInputAnswers(questions, draft), {
    approach: ["B"],
    details: ["Keep the migration reversible"],
  });
  assert.equal(
    buildUserInputAnswers(questions, {
      ...draft,
      usingOther: { approach: true },
      custom: { approach: "  ", details: "Keep the migration reversible" },
    }),
    undefined,
  );
});
