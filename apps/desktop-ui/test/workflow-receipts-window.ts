import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { PlanReview } from "../src/features/plan/PlanReview.js";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { translate, type Language } from "../src/i18n/index.js";
import { attemptDetails } from "./attempt-detail-fixture.js";
import { evidenceFixture } from "./workflow-evidence-fixture.js";
import { nativeReportFixture } from "./native-report-fixture.js";
import { chooseDropdown } from "./dropdown-window.js";
import { verifyFailureDisplay } from "./execution-failure-window.js";
import { verifyFileReceipts } from "./file-receipts-window.js";

type Render = (
  state: ConversationUiState,
  language?: Language,
  connected?: boolean,
) => Promise<void>;
type Find = (selector: string) => HTMLElement | null;
type Click = (selector: string) => Promise<void>;

function verifyReviewLog(lang: Language) {
  const host = document.createElement("div");
  const root = createRoot(host);
  const log = (scenario: Parameters<typeof attemptDetails>[0]) => {
    const state = attemptDetails(scenario);
    flushSync(() =>
      root.render(
        createElement(PlanReview, {
          view: state.plans![0],
          facts: state.facts,
          disabled: true,
          t: (key) => translate(lang, key),
          onReview: async () => {
            throw new Error("unexpected_review");
          },
        }),
      ),
    );
    return host.querySelector("details:last-of-type")?.textContent ?? "";
  };
  try {
    const failed = log("conflict");
    const retry = log("retry");
    if (
      !failed.includes(translate(lang, "workflowTargetExists")) ||
      failed.includes("target_exists") ||
      !log("legacy").includes("target_exists") ||
      !retry.includes(translate(lang, "followupRetry")) ||
      !retry.includes(translate(lang, "workflowInputChanged")) ||
      /input_changed|retry_requested/.test(retry) ||
      log("empty").includes("unrecognized_detail")
    )
      throw new Error("review_log_detail");
  } finally {
    root.unmount();
  }
}

export async function verifyLateReceipts(
  render: Render,
  one: Find,
  click: Click,
) {
  await verifyFileReceipts(render, one, click);
  await verifyFailureDisplay(render, one, click);
  for (const lang of ["zh-CN", "en-US"] as const) {
    verifyReviewLog(lang);
    const late = attemptDetails("retry", 3);
    const receipt = `${translate(lang, "followupRetry")} #3 · ${translate(lang, "run_bound")} #4`;
    await render(attemptDetails("conflict", 1), lang);
    const attempt = () => one(".workflow-attempt");
    if (
      !attempt()?.textContent?.includes(translate(lang, "stepNoDispatch")) ||
      attempt()?.textContent?.includes(translate(lang, "workflowUnbound")) ||
      attempt()?.querySelector("button")
    )
      throw new Error("attempt_pre_dispatch");
    await render(late, lang);
    if (!attempt()?.querySelector("strong")?.textContent?.includes(receipt))
      throw new Error("attempt_late_receipt");
    await click(".workflow-attempt button");
    for (const connected of [true, false]) {
      await render(late, lang, connected);
      const text = one(".instance-attempt")?.textContent;
      if (
        !text?.includes(receipt) ||
        one(".attempt-actions") ||
        text.includes(translate(lang, "instance_unknown")) === connected
      )
        throw new Error("attempt_late_target");
    }
    await click('[data-panel="workflow"]');
  }
}
export async function verifyReportSource(
  render: Render,
  one: Find,
  click: Click,
) {
  const { state, graph, report } = evidenceFixture();
  const summary = () => one(".implementation-panel")?.textContent;
  const altered = structuredClone(graph);
  altered.nodes[0].title = "wrong-title";
  await render({ ...state, workflows: [altered] });
  if (
    one(".workflow") ||
    summary()?.includes("fixture-opinion") ||
    !summary()?.includes("check.js") ||
    !one('.implementation-panel [role="alert"]')?.textContent?.includes(
      "could not be verified",
    )
  )
    throw new Error("workflow_record_conflict");
  await render({
    ...state,
    implementations: [{ ...report, source: "native", retries: 0 }],
  });
  if (
    one('.workflow, .implementation-panel [role="alert"]') ||
    summary()?.includes("fixture-opinion") ||
    !summary()?.includes("check.js")
  )
    throw new Error("workflow_native_collision");
  const native = nativeReportFixture();
  for (const language of ["zh-CN", "en-US"] as const) {
    await render(native.before, language);
    const tools = () => one(".native-report-tools");
    const record = one(".implementation-panel details");
    if (!(record instanceof HTMLDetailsElement))
      throw new Error("native_record_missing");
    record.open = true;
    await click(".native-report-tools .execution-preview summary");
    if (
      tools()?.querySelectorAll(".execution-preview").length !== 32 ||
      !tools()?.textContent?.includes("#2 · #4") ||
      !tools()
        ?.querySelector(".execution-preview[open]")
        ?.textContent?.includes("first-only") ||
      !tools()?.textContent?.includes(translate(language, "activityLimit"))
    )
      throw new Error("native_record_detail");
    await render(native.after, language);
    const clipped = translate(language, "diagramToolsClipped")
      .replace("{count}", "32")
      .replace("{shown}", "0");
    if (
      !tools()?.textContent?.includes(clipped) ||
      !tools()?.textContent?.includes(translate(language, "activityLimit")) ||
      !summary()?.includes("verify.test.js") ||
      !summary()?.includes(translate(language, "evidence_incomplete")) ||
      summary()?.includes("later-only") ||
      one(".native-report-tools .execution-preview")
    )
      throw new Error("native_record_evicted");
    await render({ ...native.after, instances: [] }, language);
    if (
      !summary()?.includes(translate(language, "diagramToolsUnavailable")) ||
      !summary()?.includes("verify.test.js") ||
      one(".native-report-turn")
    )
      throw new Error("native_record_unknown");
    await verifyTurnRecord(native.paired, language, render, one, click);
  }
}

async function verifyTurnRecord(
  paired: ConversationUiState,
  language: Language,
  render: Render,
  one: Find,
  click: Click,
) {
  const link = ".native-report-turn button";
  const version = () => one(".implementation-panel .diagram-version");
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const verify = (model: string, start: string, end: string) => {
    const events = t("diagramTurnEvents")
      .replace("{start}", start)
      .replace("{end}", end);
    if (
      one(".native-report-turn strong")?.textContent !==
        `${t("diagramTurnModel")} · ${model}` ||
      one(".native-report-turn small")?.textContent !== events ||
      !one(link)?.getAttribute("aria-label")?.includes(events)
    )
      throw Error("native_turn_receipt");
  };
  await render(paired, language);
  chooseDropdown(version(), "fresh-snapshot");
  await click(".implementation-panel details summary");
  verify("fixture-beta", "#107", "#108");
  if (
    !one(".native-report-tools")?.textContent?.includes(t("diagramToolsEmpty"))
  )
    throw Error("native_turn_empty");
  chooseDropdown(version(), "snapshot");
  await click(".implementation-panel details summary");
  verify("fixture-alpha", "#1", "#37");
  await click(link);
  if (
    one(".instance-detail > small")?.textContent !== "root first" ||
    one(".instance-detail") !== document.activeElement ||
    !one(".instance-detail > strong")?.textContent?.includes("fixture-alpha")
  )
    throw Error("native_turn_target");
  await click(".diagram-return");
  verify("fixture-alpha", "#1", "#37");
  if (
    document.activeElement !== one(link) ||
    !one(".implementation-panel details[open]")
  )
    throw Error("native_turn_return");

  const partial = structuredClone(paired);
  const first = partial.instances!.find((row) => row.turn === "first")!;
  delete first.model;
  delete first.nativeReceipt!.end;
  await render(partial, language);
  verify("—", "#1", "—");
  for (const conflict of [
    [...partial.instances!, { ...first }],
    partial.instances!.map((row) =>
      row === first ? { ...row, firstSeq: 9 } : row,
    ),
  ]) {
    await render({ ...partial, instances: conflict }, language);
    if (
      one(".native-report-turn") ||
      !one(".implementation-panel")?.textContent?.includes("verify.test.js")
    )
      throw Error("native_turn_conflict");
  }
}

export async function verifySummaryOutcomes(
  render: (state: ConversationUiState, language: Language) => Promise<void>,
  one: (s: string) => HTMLElement | null,
) {
  const warning = () => one(".implementation-panel > .unconfirmed-results");
  if (warning()) throw new Error("summary_wrong_warning");
  for (const language of ["zh-CN", "en-US"] as const) {
    const { state, graph, report } = evidenceFixture(true);
    const missing = translate(language, "assessmentMissing");
    const unavailable = translate(language, "assessment_unavailable");
    const visible = () => one(".implementation-panel")?.innerText ?? "";
    await render({ ...state, assessments: [] }, language);
    if (!visible().includes(missing) || visible().includes(unavailable))
      throw new Error("summary_missing_receipt");
    await render(
      {
        ...state,
        assessments: [
          { ...state.assessments![0], result: "unavailable", summary: null },
        ],
      },
      language,
    );
    if (
      visible().includes(missing) ||
      !visible().includes(`audit · ${unavailable}`) ||
      visible().includes("fixture-opinion")
    )
      throw new Error("summary_unavailable_receipt");
    await render(state, language);
    const result = warning();
    const body = one(".implementation-panel")?.innerText ?? "";
    const hint = translate(language, "executorUnconfirmed");
    if (
      !result ||
      body.includes(missing) ||
      body.includes(unavailable) ||
      !result.getClientRects().length ||
      !result.innerText.includes(translate(language, "instance_unknown")) ||
      !result.innerText.includes(`a · ${graph.nodes[0].title} · #7`) ||
      result.innerText.includes("#8") ||
      !body.includes(hint) ||
      !body.includes(translate(language, "instance_failed")) ||
      body.indexOf(hint) > body.indexOf("audit · fixture-opinion") ||
      one(".implementation-panel > details[open]")
    )
      throw new Error("summary_unknown_missing");
    await render(
      { ...state, facts: state.facts?.filter((f) => f.index !== 7) },
      language,
    );
    if (
      warning() ||
      !one(".implementation-panel > [role=alert]")?.innerText.includes(
        translate(language, "diagramRecordMissing"),
      )
    )
      throw new Error("summary_unknown_unverified");
    await render(
      { ...state, implementations: [{ ...report, source: "native" }] },
      language,
    );
    if (warning()) throw new Error("summary_unknown_native");
  }
}
