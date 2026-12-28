import type { ConversationUiState } from "../src/app/conversation-state.js";
import { isInspectRequest } from "@corax/protocol";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { WorkflowPanel } from "../src/features/workbench/WorkflowPanel.js";
import { translate, type Language } from "../src/i18n/index.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";
import { retryFixture } from "./workflow-retry-fixture.js";

function interruptedWrite() {
  const state = retryFixture();
  const step = state.plans![0].revision.draft.steps[0];
  const graph = state.workflows![0];
  const file = "output.js",
    sha256 = "c".repeat(64);
  step.allowedCapabilities = ["create"];
  step.workspaceScope = [file];
  step.expectedArtifacts = [file];
  const facts = state.facts!;
  facts[10] = { ...facts[10], state: "intent", file, sha256 };
  facts[11].state = graph.status = graph.nodes[0].state = "interrupted";
  graph.artifacts = [
    { stepId: "a", file, sha256, index: 11, action: "unconfirmed" },
  ];
  return state;
}

async function verifyInspection(language: Language) {
  const host = document.createElement("div");
  const root = createRoot(host);
  const conversation = interruptedWrite();
  const { runId, hash, generatedAt } = conversation.workflows![0];
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const sent: unknown[] = [];
  try {
    flushSync(() =>
      root.render(
        createElement(WorkflowPanel, {
          t,
          language,
          connected: true,
          conversation,
          open: () => {
            throw new Error("unexpected_file_target");
          },
          inspect: async (request) => {
            sent.push(request);
            return {
              ok: true,
              sessionId: conversation.sessionId,
              inspection: {
                runId,
                hash,
                index: sent.length === 1 ? 12 : 11,
                observedAt: generatedAt,
                state: "matches",
              },
            };
          },
        }),
      ),
    );
    const changeSummary = host
      .querySelector(".agent-monitor > small")
      ?.textContent?.trim();
    if (!changeSummary?.endsWith("· —") || changeSummary.endsWith("· ·"))
      throw new Error("workflow_empty_changes_summary");
    const row = host.querySelector(".workflow-file");
    const button = row?.querySelector("button");
    const status = row?.querySelector('[role="status"]');
    if (
      !row ||
      !button ||
      button.textContent !== t("inspectNow") ||
      !status ||
      sent.length
    )
      throw new Error("file_inspect_initial");
    for (const message of ["inspectFailed", "inspect_matches"] as const) {
      const displayed = new Promise<void>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (!status.textContent?.includes(t(message))) return;
          observer.disconnect();
          clearTimeout(timer);
          resolve();
        });
        const timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error("file_inspect_result"));
        }, 2500);
        observer.observe(status, {
          subtree: true,
          characterData: true,
          childList: true,
        });
      });
      flushSync(() => button.click());
      await displayed;
      const request = sent.at(-1);
      if (
        !isInspectRequest(request) ||
        request.sessionId !== conversation.sessionId ||
        request.runId !== runId ||
        request.hash !== hash ||
        request.index !== 11 ||
        sent.length !== (message === "inspectFailed" ? 1 : 2) ||
        !row.textContent?.includes(t("flowUnconfirmed")) ||
        row.textContent.includes(t("flowCreatedByCorax")) ||
        !row.textContent.includes(t("inspectHint"))
      )
        throw new Error("file_inspect_scope");
    }
  } finally {
    root.unmount();
  }
}

export async function verifyFileReceipts(
  render: (
    state: ConversationUiState,
    language: Language,
    connected: boolean,
  ) => Promise<void>,
  one: (s: string) => HTMLElement | null,
  click: (s: string) => Promise<void>,
) {
  for (const lang of ["zh-CN", "en-US"] as const) {
    await verifyInspection(lang);
    const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
    const { state } = artifactAttemptFixture();
    await render(state, lang, false);
    const first = ".workflow-file",
      second = ".workflow-file + .workflow-file";
    const created = one(first)?.textContent;
    const checked = one(second)?.textContent;
    if (
      !one(".workflow h4")?.textContent?.includes(t("flowFileReceipts")) ||
      !one(".workflow-node")?.textContent?.includes(t("planCreateBoundary")) ||
      !created?.includes("#12 · a") ||
      !created.includes(t("flowCreatedByCorax")) ||
      !created.includes(t("flowContentProvider")) ||
      !created.includes(t("workflowAttempt").replace("{number}", "2")) ||
      !checked?.includes("#15 · c") ||
      !checked.includes(t("flowChecksum")) ||
      checked.includes(t("flowContentProvider")) ||
      !checked.includes(t("instance_local"))
    )
      throw new Error("workflow_file_roles");
    for (const [selector, index] of [
      [first, 13],
      [second, 16],
    ] as const) {
      await click(`${selector} button`);
      if (
        !one(".instance-attempt")?.textContent?.endsWith(`#${index}`) ||
        one(".attempt-actions") ||
        (index === 13 &&
          one(".instance-detail > small")?.textContent !== "second two")
      )
        throw new Error("workflow_file_target");
      await click('[data-panel="workflow"]');
    }
    await render(
      {
        ...state,
        instances: state.instances?.filter((x) => x.thread !== "second"),
      },
      lang,
      false,
    );
    if (
      one(first)?.querySelector("button") ||
      !one(first)?.textContent?.includes("#12 · a") ||
      !one(second + " button")
    )
      throw new Error("workflow_file_evicted");
    await render(interruptedWrite(), lang, false);
    const intent = one(first)?.textContent;
    if (
      !intent?.includes("#11 · a") ||
      !intent.includes(t("flowUnconfirmed")) ||
      !intent.includes(t("flowExpectedDigest")) ||
      intent.includes(t("flowCreatedByCorax")) ||
      one(first + " button")
    )
      throw new Error("workflow_file_unconfirmed");
    await render(retryFixture(), lang, false);
    if (
      one(first) ||
      !one(".workflow")?.textContent?.includes(t("flowNoFileReceipts")) ||
      one(".workflow-node")?.textContent?.includes(t("planCreateBoundary"))
    )
      throw new Error("workflow_file_empty");
  }
}
