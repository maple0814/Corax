import { Button } from "@base-ui/react/button";
import { Field } from "@base-ui/react/field";
import { useEffect, useRef, useState } from "react";
import type {
  CoraxCommandResultEnvelope,
  UserInputAnswers,
} from "@corax/protocol";
import type { ConversationUserInput } from "../../app/conversation-state.js";
import type { TranslationKey } from "../../i18n/index.js";
import {
  autoAdvanceAfterOption,
  buildUserInputAnswers,
  USER_INPUT_OPTION_ADVANCE_DELAY_MS,
} from "./user-input-draft.js";

type Props = {
  request: ConversationUserInput;
  disabled: boolean;
  t: (key: TranslationKey) => string;
  respond: (
    inputId: string,
    answers: UserInputAnswers,
  ) => Promise<CoraxCommandResultEnvelope>;
};

export function UserInputComposerCard({
  request,
  disabled,
  t,
  respond,
}: Props) {
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [usingOther, setUsingOther] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [deliveryUnknown, setDeliveryUnknown] = useState(false);
  const [failed, setFailed] = useState(false);
  const autoAdvanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const advanceRef = useRef<() => void>(() => undefined);
  const customAnswerRef = useRef<HTMLTextAreaElement>(null);
  const requestStatusRef = useRef(request.status);
  requestStatusRef.current = request.status;
  const question = request.questions[questionIndex];

  function clearAutoAdvance(): void {
    if (autoAdvanceTimer.current === null) return;
    clearTimeout(autoAdvanceTimer.current);
    autoAdvanceTimer.current = null;
  }

  useEffect(
    () => () => {
      clearAutoAdvance();
    },
    [disabled, request.inputId, request.status],
  );

  useEffect(() => {
    if (question && usingOther[question.id]) customAnswerRef.current?.focus();
  }, [question?.id, usingOther]);

  if (!question) return null;

  if (request.status === "answered") {
    const delivered = request.delivery === "sent";
    const uncertain = request.delivery === "unknown" || deliveryUnknown;
    return (
      <section className="user-input-card" aria-live="polite">
        <div className="user-input-card-heading">
          <strong>{t("userInputAnswered")}</strong>
          <span role="status">
            {delivered
              ? t("userInputSent")
              : uncertain
                ? t("userInputDeliveryUnknown")
                : t("userInputSending")}
          </span>
        </div>
        <div className="user-input-answer-list">
          {request.questions.map((item) => (
            <div key={item.id}>
              <span>{item.header}</span>
              <p>{request.answers?.[item.id]?.join(", ") ?? ""}</p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (request.status !== "pending")
    return (
      <section className="user-input-card" role="status">
        <div className="user-input-card-heading">
          <strong>{t("userInputClosed")}</strong>
        </div>
        <p className="user-input-question">{question.question}</p>
      </section>
    );
  const isFreeText = question.options.length === 0 || usingOther[question.id];
  const answer = isFreeText
    ? (custom[question.id] ?? "")
    : (selected[question.id] ?? "");
  const canGoBack = questionIndex > 0;
  const isLastQuestion = questionIndex === request.questions.length - 1;
  const answers = buildUserInputAnswers(request.questions, {
    selected,
    custom,
    usingOther,
  });
  const canSubmit = answers !== undefined;
  const localDisabled = disabled || submitting;

  async function submitAnswers(): Promise<void> {
    if (localDisabled || requestStatusRef.current !== "pending" || !canSubmit)
      return;
    if (!answers) return;
    setSubmitting(true);
    setFailed(false);
    setDeliveryUnknown(false);
    try {
      const result = await respond(request.inputId, answers);
      if (!result.ok) {
        setFailed(true);
        if (result.error?.code === "user_input_delivery_unknown")
          setDeliveryUnknown(true);
      }
    } catch {
      setFailed(true);
      setDeliveryUnknown(true);
    } finally {
      setSubmitting(false);
    }
  }

  function advanceQuestion(): void {
    if (localDisabled || requestStatusRef.current !== "pending") return;
    if (isLastQuestion) {
      void submitAnswers();
      return;
    }
    setQuestionIndex((index) =>
      Math.min(index + 1, request.questions.length - 1),
    );
  }

  advanceRef.current = advanceQuestion;

  function scheduleOptionAdvance(): void {
    clearAutoAdvance();
    autoAdvanceTimer.current = setTimeout(() => {
      autoAdvanceTimer.current = null;
      advanceRef.current();
    }, USER_INPUT_OPTION_ADVANCE_DELAY_MS);
  }

  return (
    <section
      className="user-input-card"
      data-input-id={request.inputId}
      data-turn-id={request.turnId}
      aria-label={t("userInputRequired")}
    >
      <div className="user-input-card-heading">
        <strong>{question.header}</strong>
        {request.questions.length > 1 && (
          <span>
            {t("userInputQuestionCount")
              .replace("{current}", String(questionIndex + 1))
              .replace("{total}", String(request.questions.length))}
          </span>
        )}
      </div>
      <p className="user-input-question">{question.question}</p>
      {question.options.length > 0 && (
        <div
          className="user-input-options"
          role="group"
          aria-label={question.question}
        >
          {question.options.map((option) => (
            <Button
              key={option.label}
              type="button"
              className="user-input-option"
              aria-pressed={
                !usingOther[question.id] &&
                selected[question.id] === option.label
              }
              disabled={localDisabled}
              onClick={() => {
                clearAutoAdvance();
                setUsingOther((prior) => ({ ...prior, [question.id]: false }));
                setSelected((prior) => ({
                  ...prior,
                  [question.id]: option.label,
                }));
                setFailed(false);
                if (autoAdvanceAfterOption(question)) scheduleOptionAdvance();
              }}
            >
              <span>{option.label}</span>
              {option.description && <small>{option.description}</small>}
            </Button>
          ))}
          {question.isOther && (
            <Button
              type="button"
              className="user-input-option"
              aria-pressed={usingOther[question.id] === true}
              disabled={localDisabled}
              onClick={() => {
                clearAutoAdvance();
                setUsingOther((prior) => ({ ...prior, [question.id]: true }));
                setFailed(false);
              }}
            >
              <span>{t("userInputOther")}</span>
            </Button>
          )}
        </div>
      )}
      {isFreeText && (
        <Field.Root render={<div style={{ display: "contents" }} />}>
          <Field.Control
            render={
              <textarea
                ref={customAnswerRef}
                className="user-input-custom-answer"
                value={custom[question.id] ?? ""}
                onChange={(event) => {
                  clearAutoAdvance();
                  setCustom((prior) => ({
                    ...prior,
                    [question.id]: event.target.value,
                  }));
                  setFailed(false);
                  setDeliveryUnknown(false);
                }}
                placeholder={t("userInputCustomPlaceholder")}
                aria-label={t("userInputCustomPlaceholder")}
                disabled={localDisabled}
                rows={2}
              />
            }
          />
        </Field.Root>
      )}
      <div className="user-input-card-footer">
        <div className="user-input-card-navigation">
          {canGoBack && (
            <Button
              type="button"
              disabled={localDisabled}
              onClick={() => {
                clearAutoAdvance();
                setQuestionIndex((index) => Math.max(0, index - 1));
              }}
            >
              {t("userInputPrevious")}
            </Button>
          )}
          {!isLastQuestion && (
            <Button
              type="button"
              disabled={localDisabled || !answer.trim()}
              onClick={() => {
                clearAutoAdvance();
                advanceQuestion();
              }}
            >
              {t("userInputNext")}
            </Button>
          )}
        </div>
        {isLastQuestion && (
          <Button
            type="button"
            className="user-input-submit"
            disabled={localDisabled || !canSubmit}
            onClick={() => void submitAnswers()}
          >
            {submitting ? t("userInputSending") : t("userInputSubmit")}
          </Button>
        )}
      </div>
      {failed && (
        <p className="user-input-card-error" role="alert">
          {deliveryUnknown
            ? t("userInputDeliveryUnknown")
            : t("userInputResponseFailed")}
        </p>
      )}
    </section>
  );
}
