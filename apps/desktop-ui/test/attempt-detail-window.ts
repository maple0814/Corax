import {
  translate,
  type Language,
  type TranslationKey,
} from "../src/i18n/index.js";
import { attemptDetails } from "./attempt-detail-fixture.js";

type Render = (
  state: ReturnType<typeof attemptDetails>,
  target: string,
  language: Language,
  contextOnly: boolean,
) => Promise<void>;

export async function verifyAttemptDetails(host: HTMLElement, render: Render) {
  for (const language of ["zh-CN", "en-US"] as const) {
    const t = (key: TranslationKey) => translate(language, key);
    const show = async (
      state: ReturnType<typeof attemptDetails>,
      target = "a:1",
      context = false,
    ) => {
      await render(state, "run:" + target, language, context);
      const article = host.querySelector<HTMLElement>(".instance-detail")!;
      const inputs =
        article.querySelector<HTMLDetailsElement>(".attempt-inputs");
      if (inputs) inputs.open = true;
      if (
        article.querySelector(".attempt-actions") ||
        /retry_requested|stop_requested|input_changed|unrecognized_detail/.test(
          article.innerText,
        )
      )
        throw new Error("attempt_detail_leak");
      return {
        text: article.innerText,
        inputs,
        output: article.querySelector("pre"),
      };
    };
    const queued = await show(attemptDetails("conflict", 0));
    const conflict = attemptDetails("conflict");
    const failed = await show(conflict);
    const skipped = await show(conflict, "b:1", true);
    if (
      !queued.text.includes(t("stepQueued")) ||
      !skipped.text.includes(t("instance_skipped")) ||
      !failed.text.includes(t("workflowTargetExists")) ||
      failed.text.includes("target_exists") ||
      [queued, skipped, failed].some(
        (x) => x.inputs || x.output || !x.text.includes(t("inputNoDispatch")),
      )
    )
      throw new Error("attempt_detail_no_dispatch");

    const dispatched = await show(attemptDetails("empty", 1), "b:1");
    const empty = await show(attemptDetails("empty"), "b:1");
    const legacy = await show(attemptDetails("legacy"));
    if (
      !dispatched.text.includes(t("stepAwaitingBinding")) ||
      !empty.text.includes(t("flowFailure")) ||
      !empty.text.includes(t("workflowUnbound")) ||
      !empty.text.includes(t("inputNone")) ||
      empty.output ||
      legacy.output?.textContent !== "target_exists" ||
      !legacy.text.includes(t("inputNotListed")) ||
      legacy.text.includes(t("inputNone")) ||
      legacy.text.includes(t("workflowUnbound")) ||
      legacy.text.includes(t("workflowTargetExists"))
    )
      throw new Error("attempt_detail_legacy");
    for (const [kind, through, label] of [
      ["retry", 3, "followupRetry"],
      ["cancel", 3, "followupStop"],
      ["cancel", 4, "instance_cancelled"],
    ] as const) {
      const { text, output } = await show(attemptDetails(kind, through));
      if (output || !text.includes(t(label)))
        throw new Error("attempt_detail_stop");
    }
    const retry = attemptDetails("retry");
    for (const context of [false, true]) {
      const first = await show(retry, "a:1", context);
      const second = await show(retry, "a:2", context);
      if (
        first.output ||
        second.output ||
        !first.text.includes(t("instance_retry")) ||
        !first.text.includes(t("run_dispatch") + " #2") ||
        !first.text.includes("a".repeat(64)) ||
        first.text.includes("b".repeat(64)) ||
        !second.text.includes(t("workflowInputChanged")) ||
        !second.text.includes(t("run_dispatch") + " #6") ||
        !second.text.includes("b".repeat(64)) ||
        second.text.includes("a".repeat(64))
      )
        throw new Error("attempt_detail_versions");
    }
  }
}
