import { dropdownOptions, chooseDropdown } from "./dropdown-window.js";
import {
  verifyLateReceipts,
  verifyReportSource,
  verifySummaryOutcomes,
} from "./workflow-receipts-window.js";
import { verifyDiagramReturn } from "./diagram-return-window.js";
import { verifyReporterNavigation } from "./reporter-navigation-window.js";
import { verifyFollowupProvenance } from "./followup-provenance-window.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";
// Debug-only component check. Replay committed-shaped events through the
// production reducer, then use the drawer's own instance navigation.
import { createElement as h, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { WorkPanel } from "../src/app/workbench.js";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { useWindowDrafts } from "../src/app/use-window-drafts.js";
import { followupDraft } from "../src/features/workbench/followup-draft.js";
import { ActivityDrawer } from "../src/components/ActivityDrawer.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { translate, type Language } from "../src/i18n/index.js";
import { retryFixture } from "./workflow-retry-fixture.js";
import { evidenceFixture } from "./workflow-evidence-fixture.js";
import { comparisonFixture } from "./workflow-comparison-fixture.js";
import { sameNameFixture } from "./instance-label-fixture.js";

const prefs = {
  ...defaultPreferences,
  general: { ...defaultPreferences.general, showEndedAgents: false },
};

function Probe({
  conversation,
  language,
  connected,
}: {
  conversation: ConversationUiState;
  language: Language;
  connected: boolean;
}) {
  const [panel, setPanel] = useState<WorkPanel | undefined>("workflow");
  const { draft, setDraft } = useWindowDrafts(
    "fixture",
    "test-runner",
    conversation,
  );
  return h(
    PreferencesContext.Provider,
    { value: prefs },
    h("output", { className: "followup-result" }, draft),
    h(ActivityDrawer, {
      workspace: "fixture",
      followup: followupDraft(draft, setDraft, () => setPanel(undefined)),
      conversation,
      panel,
      setPanel,
      active: false,
      language,
      t: (key) => translate(language, key),
      api: {
        connected,
        threshold: 80,
        intervene: async () => {
          throw new Error("attempt_command");
        },
      },
    }),
  );
}

export async function verifyRetryNavigation() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const one = (s: string) => host.querySelector<HTMLElement>(s);
  const click = async (s: string) => {
    const target = one(s);
    if (!target) throw new Error("attempt_missing_control");
    flushSync(() => target.click());
  };
  const render = async (
    conversation: ConversationUiState,
    language: Language = "en-US",
    connected = true,
  ) => {
    flushSync(() =>
      root.render(h(Probe, { conversation, language, connected })),
    );
  };
  const checkTarget = (receipt: string, label: string, evidence: string) => {
    const selected = one('.instance-entry[aria-pressed="true"]');
    const detail = one(".instance-attempt")?.textContent;
    if (
      !selected ||
      !selected.textContent?.includes(" · a") ||
      one(".instance-detail > small")?.textContent !== receipt ||
      !detail?.includes(label) ||
      !detail.endsWith(evidence) ||
      one(".attempt-actions") ||
      !one('[role="status"]')?.textContent?.includes("Temporarily")
    )
      throw new Error("attempt_wrong_target");
  };
  const back = async () => {
    await click('[data-panel="workflow"]');
  };
  try {
    await verifyLateReceipts(render, one, click);
    await render(retryFixture(8));
    await click(".workflow-node summary");
    const first =
      '.workflow-attempt button[aria-label="View instance · a · Attempt 1 · #7"]';
    const next =
      '.workflow-attempt button[aria-label="View instance · a · Attempt 2 · #11"]';
    const attempts = host.querySelectorAll(
      ".workflow-node[open] .workflow-attempt",
    );
    if (
      attempts.length !== 2 ||
      attempts[1].querySelector("button") ||
      !attempts[1].textContent?.includes("No instance binding") ||
      !attempts[0].textContent?.includes("#6 · same · Retry requested") ||
      Array.from(
        attempts[0].querySelectorAll("small"),
        (x) => x.textContent?.split(" ")[0],
      ).join() !== "#2,#3,#6,#7"
    )
      throw new Error("attempt_unbound");
    await click(first);
    checkTarget("first one", "Attempt 1", "#7");
    await click('[data-panel="context"]');
    if (
      one(".instance-detail > small")?.textContent !== "first one" ||
      one(".attempt-actions")
    )
      throw new Error("attempt_context_changed");
    await click('[data-panel="agents"]');
    checkTarget("first one", "Attempt 1", "#7");
    const final = retryFixture();
    await render(final);
    checkTarget("first one", "Attempt 1", "#7");
    await back();
    await click(".workflow .workflow-node summary");
    if (!one(".workflow " + first)) throw new Error("attempt_retry_lost");
    await click(".workflow " + next);
    checkTarget("second two", "Attempt 2", "#11");
    const trimmed = {
      ...final,
      instances: final.instances?.filter((x) => x.thread !== "second"),
    };
    await render(trimmed);
    if (one(".instance-detail, .attempt-actions"))
      throw new Error("attempt_fallback");
    await back();
    await click(".workflow-node summary");
    if (
      one(next) ||
      !one(first) ||
      !one(".workflow-node[open]")?.textContent?.includes("cannot be verified")
    )
      throw new Error("attempt_evicted");
    const broken = retryFixture();
    broken.workflows![0].nodes[0].retries = [5];
    await render(broken);
    if (
      one(".workflow-node, .workflow-followup") ||
      !one(".agent-monitor")?.textContent?.includes("Incomplete evidence")
    )
      throw new Error("attempt_wrong_retry");
    for (const language of ["zh-CN", "en-US"] as const) {
      const unknown = translate(language, "instance_unknown");
      const guidance = translate(language, "executorUnconfirmed");
      await render(retryFixture(7, true), language);
      if (
        !one(".workflow-node summary")?.textContent?.includes(unknown) ||
        one(".workflow-followup")
      )
        throw new Error("attempt_unknown_live");
      await render(retryFixture(9, true), language);
      if (
        !one(".workflow header")?.textContent?.includes(
          translate(language, "run_failed"),
        ) ||
        !one(".workflow .workflow-node summary")?.textContent?.includes(
          unknown,
        ) ||
        !one(".workflow .workflow-attempt strong")?.textContent?.includes(
          unknown,
        ) ||
        !one('.workflow [role="alert"]')?.textContent?.includes(guidance) ||
        !one(".workflow-followup pre")?.textContent?.includes(
          `${unknown} #7`,
        ) ||
        one(".workflow")?.textContent?.includes("executor_unknown")
      )
        throw new Error("attempt_unknown_final");
      await click(".workflow .workflow-attempt button");
      if (
        !one(".instance-detail")?.textContent?.includes(guidance) ||
        one(".instance-detail pre, .attempt-actions")
      )
        throw new Error("attempt_unknown_monitor");
      await back();
    }
    const comparisons = async () => {
      for (const language of ["zh-CN", "en-US"] as const) {
        const missing = translate(language, "workflowComparisonUnavailable");
        const same = translate(language, "noDifferences");
        await render(comparisonFixture().state, language);
        if (
          !one(".workflow-comparison")?.textContent?.includes(same) ||
          one(".workflow")?.textContent?.includes(missing)
        )
          throw new Error("comparison_confirmed");
        await render(comparisonFixture("after").state, language);
        if (
          one(".workflow-comparison") ||
          !one(".workflow")?.textContent?.includes(missing) ||
          one(".workflow")?.textContent?.includes(same) ||
          !one(".workflow")?.textContent?.includes("fixture-opinion")
        )
          throw new Error("comparison_unverified");
      }
    };
    await comparisons();
    await verifyReporterNavigation(render, one, click);
    await verifyFollowupProvenance(render, one, click);
    for (const language of ["zh-CN", "en-US"] as const) {
      const state = {
        ...comparisonFixture().state,
        threadId: "feedback-" + language,
      };
      const result = () => one(".followup-result")?.textContent;
      const preview = () => one(".workflow-followup pre")?.textContent;
      const blocked = () => one(".workflow-followup button:disabled");
      await render({ ...state, historyReadOnly: true }, language);
      if (!blocked()) throw new Error("followup_readonly");
      await render(state, language, false);
      if (!blocked()) throw new Error("followup_offline");
      await render(state, language);
      await click(".workflow-followup summary");
      if (
        result() ||
        !preview()?.includes(translate(language, "followupRetry") + " #6") ||
        !preview()
          ?.split("\n")
          .some(
            (line) =>
              line.includes(
                translate(language, "workflowAttempt").replace("{number}", "2"),
              ) &&
              line.includes(translate(language, "run_dispatch") + " #8") &&
              line.includes(translate(language, "run_bound") + " #9") &&
              line.endsWith(translate(language, "run_succeeded") + " #11"),
          ) ||
        !one(".workflow-followup[open]") ||
        blocked()
      )
        throw new Error("followup_preview");
      const selector = one(".agent-monitor > .ui-select");
      if (!(selector instanceof HTMLButtonElement))
        throw new Error("followup_selector");
      chooseDropdown(selector, "old");
      if (
        one(".workflow-followup[open]") ||
        !preview()?.includes("prior") ||
        preview()?.includes("fixture-opinion")
      )
        throw new Error("followup_switched");
      await click(".workflow-followup summary");
      const text = preview();
      await click(".workflow-followup button");
      if (!text || result() !== text || one(".activity-drawer.is-open"))
        throw new Error("followup_fill");
      await click(".activity-drawer-toggle");
      await back();
      if (
        !blocked() ||
        !one(".workflow-followup")?.textContent?.includes(
          translate(language, "followupOccupied"),
        )
      )
        throw new Error("followup_occupied");
      await render({ ...state, sessionId: "another" }, language);
      if (result() || one(".workflow-followup"))
        throw new Error("followup_cross_group");
      await render(state, language);
      if (result() !== text || !blocked()) throw new Error("followup_restore");
    }
    const { state, report } = evidenceFixture();
    await render(state);
    await click('[data-panel="implementation"]');
    await comparisons();
    await render(state);
    const summary = () => one(".implementation-panel")?.textContent;
    if (!one(".workflow") || !summary()?.includes("audit · fixture-opinion"))
      throw new Error("workflow_opinion_missing");
    await verifySummaryOutcomes(render, one);
    await verifyDiagramReturn(host, render);
    for (const language of ["zh-CN", "en-US"] as const) {
      const { state: withFiles, report: linked } = artifactAttemptFixture();
      const creator = ".diagram-receipt:first-of-type";
      const receipt = (n: number) =>
        ".diagram-receipts > .diagram-receipt:nth-child(" + n + ")";
      const returnToReport = async () => {
        await click('[data-panel="implementation"]');
      };
      const foreign = structuredClone(withFiles);
      foreign.plans![0].revision.workspace = "other-project";
      foreign.plans![0].review!.workspace = "other-project";
      await render(foreign, language);
      if (
        one(".diagram-receipt, .implementation-panel .workflow") ||
        !one(".implementation-panel [role=alert]")?.textContent?.includes(
          translate(language, "diagramRecordMissing"),
        )
      )
        throw new Error("diagram_foreign_artifact");
      await render(withFiles, language, false);
      await click(".implementation-panel > details > summary");
      await click(".implementation-panel .workflow-node summary");
      const runAttempts = host.querySelectorAll(
        ".implementation-panel .workflow-node[open] .workflow-attempt button",
      );
      if (
        runAttempts.length !== 2 ||
        !runAttempts[0].getAttribute("aria-label")?.endsWith("#7") ||
        !runAttempts[1].getAttribute("aria-label")?.endsWith("#13")
      )
        throw new Error("diagram_run_attempts");
      await click(
        ".implementation-panel .workflow-node[open] .workflow-attempt button",
      );
      if (
        one(".instance-detail > small")?.textContent !== "first one" ||
        one(".attempt-actions")
      )
        throw new Error("diagram_first_attempt");
      await returnToReport();
      if (
        !one(creator) ||
        !one(receipt(1))?.textContent?.includes(
          translate(language, "run_created") + " · #12",
        ) ||
        !one(receipt(1))?.textContent?.includes("Create service") ||
        !one(receipt(2))?.textContent?.includes(
          translate(language, "run_verified") + " · #15",
        ) ||
        !one(receipt(2))?.textContent?.includes("Verify service")
      )
        throw new Error("diagram_receipts_missing");
      await click(receipt(1) + " button");
      if (
        one(".instance-detail > small")?.textContent !== "second two" ||
        !one(".instance-attempt")?.textContent?.endsWith("#13") ||
        one(".attempt-actions")
      )
        throw new Error("diagram_wrong_creator");
      await click('[data-panel="context"]');
      if (one(".instance-detail > small")?.textContent !== "second two")
        throw new Error("diagram_context_changed");
      await returnToReport();
      await click(receipt(2) + " button");
      if (
        !one(".instance-attempt")?.textContent?.endsWith("#16") ||
        one(".attempt-actions")
      )
        throw new Error("diagram_wrong_verifier");
      await returnToReport();
      await render(
        {
          ...withFiles,
          instances: withFiles.instances?.filter((x) => x.thread !== "second"),
        },
        language,
      );
      if (
        one(receipt(1) + " button") ||
        !one(receipt(1))?.textContent?.includes(
          translate(language, "workflowUnavailable"),
        ) ||
        !one(receipt(2) + " button")
      )
        throw new Error("diagram_evicted_target");
      for (const changed of [
        { ...withFiles, facts: withFiles.facts?.filter((f) => f.index !== 11) },
        {
          ...withFiles,
          implementations: [
            {
              ...linked,
              source: "native" as const,
              retries: 0,
              changes: 0,
              files: [{ ...linked.files[0], step: null, evidence: null }],
            },
          ],
        },
      ]) {
        await render(changed, language);
        if (one(".diagram-receipt")) throw new Error("diagram_receipt_leak");
      }
    }
    await verifyReportSource(render, one, click);
    const operand = report.actions[0];
    const variants = (["no", "yes"] as const).map((when) => ({
      ...report,
      id: `guard-${when}`,
      actions: [
        {
          ...operand,
          kind: "condition" as const,
          to: "ready",
          shortcut: { when, mode: "result" as const, offset: 2 },
        },
        operand,
        { ...operand, kind: "condition" as const },
        { ...operand, to: "pay", depth: 1 },
        { ...operand, to: "finish" },
      ],
    }));
    await render({ ...state, implementations: variants });
    const text = one(".diagram-list button")?.textContent;
    if (
      !text?.includes("Yes → #4") ||
      !text.includes("No → #2") ||
      !summary()?.includes("No → Call finish") ||
      !summary()?.includes("Yes → Call pay")
    )
      throw new Error("guard_text_mismatch");
    for (const language of ["zh-CN", "en-US"] as const) {
      const conversation = sameNameFixture();
      await render(conversation, language);
      await click('[data-panel="agents"]');
      const filter = one('.agent-monitor input[type="checkbox"]');
      // Switching from context back to agents keeps this conversation's filter.
      if (
        !(filter instanceof HTMLInputElement) ||
        filter.checked !== (language === "zh-CN")
      )
        throw new Error("instance_filter_not_preserved");
      if (filter.checked) await click('.agent-monitor input[type="checkbox"]');
      const labels = Array.from(
        host.querySelectorAll(".instance-entry strong"),
        (x) => x.textContent,
      );
      const prefix = language === "zh-CN" ? "首次记录 #" : "First event #";
      if (
        labels.length !== 4 ||
        new Set(labels).size !== 4 ||
        labels.some((x) => !x?.startsWith(prefix))
      )
        throw new Error("ambiguous_instance_labels");
      await click(".instance-entry:nth-of-type(2)");
      const selected = one(".instance-detail > strong")?.textContent;
      if (selected !== labels[1]) throw new Error("wrong_instance_title");
      await click('[data-panel="context"]');
      const select = host.querySelector(".agent-monitor .ui-select");
      if (
        !(select instanceof HTMLButtonElement) ||
        dropdownOptions(select).length !== 4 ||
        select.textContent !== selected
      )
        throw new Error("instance_selection_lost");
      for (const option of dropdownOptions(select)) {
        const row = conversation.instances?.find((x) => x.key === option.value);
        chooseDropdown(select, option.value!);
        if (
          !row ||
          !labels.includes(option.textContent) ||
          !option.textContent?.startsWith(prefix + row.firstSeq + " · ") ||
          one(".instance-detail > strong")?.textContent !==
            option.textContent ||
          one(".instance-detail > small")?.textContent?.trim() !==
            [row.thread, row.turn].filter(Boolean).join(" ") ||
          one(".attempt-actions")
        )
          throw new Error("wrong_instance_context");
      }
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
