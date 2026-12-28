import { chooseDropdown } from "./dropdown-window.js";
import { flushSync } from "react-dom";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { translate, type Language } from "../src/i18n/index.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";

type Render = (
  state: ConversationUiState,
  language: Language,
  connected?: boolean,
) => Promise<void>;
export async function verifyDiagramReturn(host: HTMLElement, render: Render) {
  const el = (q: string) => host.querySelector<HTMLElement>(q);
  const click = async (q: string) => {
    const element = el(q);
    if (!element) throw Error("return_missing_control");
    flushSync(() => element.click());
  };
  const select = async (id: string) => {
    const version = el(
      ".implementation-panel .diagram-version",
    ) as HTMLButtonElement;
    chooseDropdown(version, id);
  };
  const viaToolbar = async (target: string) => {
    await click('[data-panel="' + target + '"]');
  };
  const back = ".diagram-return";
  const node = ".diagram-list button:nth-child(2)";
  const receipt = ".diagram-receipt button";
  for (const language of ["zh-CN", "en-US"] as const) {
    const { state, report } = artifactAttemptFixture();
    const original = {
      ...report,
      id: "earlier",
      actions: [
        report.actions[0],
        { ...report.actions[0], line: 6, to: "charge" },
      ],
    };
    const latest = { ...report, id: "latest" };
    const current = { ...state, implementations: [original, latest] };
    const withNew = {
      ...current,
      implementations: [original, latest, { ...latest, id: "newest" }],
    };
    const checkPosition = () => {
      if (
        (el(".implementation-panel .diagram-version") as HTMLButtonElement)
          ?.value !== original.id ||
        el(node)?.getAttribute("aria-pressed") !== "true" ||
        !el(
          ".implementation-panel > .attempt-actions button[aria-pressed=true]",
        )?.textContent?.includes(translate(language, "diagramSequence")) ||
        document.activeElement !== el(node)
      )
        throw Error("return_wrong_position");
    };
    await render(current, language, false);
    await select(original.id);
    await click(".implementation-panel > .attempt-actions button");
    await click(node);
    await click(receipt);
    if (
      !el(back) ||
      el(".instance-detail > small")?.textContent !== "second two"
    )
      throw Error("return_origin_missing");
    await viaToolbar("context");
    await render(withNew, language, false);
    await click(back);
    checkPosition();
    await click(receipt);
    await viaToolbar("implementation");
    checkPosition();
    await click(".implementation-panel > details > summary");
    await click(".implementation-panel .workflow-node summary");
    await click(
      ".implementation-panel .workflow-node[open] .workflow-attempt button",
    );
    if (el(".instance-detail > small")?.textContent !== "first one")
      throw Error("return_wrong_attempt");
    await click(back);
    if (
      !el(
        ".implementation-panel > details[open] .workflow-node[open] .workflow-attempt button",
      )
        ?.getAttribute("aria-label")
        ?.endsWith("#7") ||
      document.activeElement !==
        el(
          ".implementation-panel .workflow-node[open] .workflow-attempt button",
        )
    )
      throw Error("return_first_attempt");
    const search = el(".diagram-search input") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(search, "no-payment-result");
    flushSync(() =>
      search.dispatchEvent(new Event("input", { bubbles: true })),
    );
    if (el(receipt) || el(".diagram-list [aria-pressed=true]"))
      throw Error("return_node_not_filtered");
    await click(
      ".implementation-panel .workflow-node[open] .workflow-attempt button",
    );
    await click(back);
    if (
      el(receipt) ||
      el(".diagram-list [aria-pressed=true]") ||
      (el(".diagram-search input") as HTMLInputElement)?.value
    )
      throw Error("return_hidden_action");
    await click(node);
    await click(".diagram-receipt:nth-child(2) button");
    if (!el(back) || !el(".instance-attempt")?.textContent?.endsWith("#16"))
      throw Error("return_checksum_missing");
    await click(back);
    checkPosition();
    await click(receipt);
    await click(".activity-drawer-close");
    await click(".activity-drawer-toggle");
    await viaToolbar("implementation");
    if (
      (el(".implementation-panel .diagram-version") as HTMLButtonElement)
        ?.value !== "newest"
    )
      throw Error("return_closed_drawer");
    for (const changed of [
      { ...current, implementations: [original, { ...original }, latest] },
      { ...current, implementations: [latest] },
      { ...current, implementations: [structuredClone(original), latest] },
      { ...current, threadId: "other" },
      { ...current, sessionId: "another" },
      { ...current, rebuiltAt: "later" },
      { ...current, lastCloseEvent: "closed" },
    ]) {
      await render(current, language, false);
      await select(original.id);
      await click(receipt);
      if (!el(back)) throw Error("return_before_change");
      await render(changed, language, false);
      await render(current, language, false);
      if (el(back)) throw Error("return_binding_leak");
      await viaToolbar("implementation");
      if (
        (el(".implementation-panel .diagram-version") as HTMLButtonElement)
          ?.value !== latest.id
      )
        throw Error("return_stale_version");
    }
    await verifyReceiptLink(host, render, language, click);
  }
}

async function verifyReceiptLink(
  host: HTMLElement,
  render: Render,
  language: Language,
  click: (q: string) => Promise<void>,
) {
  const { state, report } = artifactAttemptFixture();
  const version = {
    ...report,
    id: "verified-file",
    files: [
      { ...report.files[0], step: null, evidence: null, path: "other.js" },
      report.files[0],
    ],
    actions: [
      report.actions[0],
      { ...report.actions[0], file: 1, line: 18, kind: "await" as const },
    ],
  };
  const current = {
    ...state,
    implementations: [
      report,
      version,
      { ...report, id: "other-run", basis: "other" },
    ],
  };
  const el = (q: string) => host.querySelector<HTMLElement>(q);
  const link = ".instance-file-diagram";
  await render(current, language, false);
  await click('[data-panel="workflow"]');
  await click(".workflow-node summary");
  const creator = '.workflow-attempt button[aria-label$="#13"]';
  await click(creator);
  if (
    !el(link)?.textContent?.includes(
      translate(language, "diagramLocateFile"),
    ) ||
    !el(link)?.textContent?.includes("check.js:18 · #2") ||
    !el(".instance-detail")?.textContent?.includes("#12 · check.js") ||
    el(".diagram-return") ||
    host.querySelectorAll(link).length !== 1
  )
    throw Error("attempt_diagram_link_missing");
  await click(link);
  const verify = () => {
    const target = el('.diagram-list button[aria-pressed="true"]');
    if (
      (el(".implementation-panel .diagram-version") as HTMLButtonElement)
        ?.value !== version.id ||
      !target?.textContent?.includes("check.js:18") ||
      target !== document.activeElement ||
      !el(
        ".implementation-panel > .attempt-actions button[aria-pressed=true]",
      )?.textContent?.includes(translate(language, "diagramSequence"))
    )
      throw Error("attempt_diagram_wrong_file");
  };
  verify();
  await click(".diagram-receipt:nth-child(2) button");
  if (
    !el(".instance-attempt")?.textContent?.endsWith("#16") ||
    !el(".instance-detail")?.textContent?.includes("#15 · check.js") ||
    !el(link)
  )
    throw Error("attempt_diagram_verifier_missing");
  await click(link);
  verify();
  await click(".diagram-receipt button");
  await render(
    { ...current, runGaps: [state.plans![0].revision.revisionId] },
    language,
    false,
  );
  if (
    el(link) ||
    !el(".instance-detail")?.textContent?.includes("check.js") ||
    !el(".instance-detail")?.textContent?.includes(
      translate(language, "diagramFileUnavailable"),
    )
  )
    throw Error("attempt_diagram_gap");
  await click('[data-panel="implementation"]');
}
