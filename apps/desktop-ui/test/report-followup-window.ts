import { createElement as h, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { delegationIntent } from "@corax/protocol";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { useWindowDrafts } from "../src/app/use-window-drafts.js";
import { ActivityDrawer } from "../src/components/ActivityDrawer.js";
import { RecordView } from "../src/features/desk/Records.js";
import { attemptAddress } from "../src/features/desk/resources.js";
import { followupDraft } from "../src/features/workbench/followup-draft.js";
import { translate, type Language } from "../src/i18n/index.js";
import { attemptDetails } from "./attempt-detail-fixture.js";
import { evidenceFixture } from "./workflow-evidence-fixture.js";
import { nativeReportFixture } from "./native-report-fixture.js";

type Options = {
  connected?: boolean;
  replaying?: boolean;
  active?: boolean;
  workspace?: string;
  selecting?: boolean;
};

function Probe({
  conversation,
  language,
  options,
  command,
  close,
}: {
  conversation: ConversationUiState;
  language: Language;
  options: Options;
  command: () => Promise<never>;
  close: () => void;
}) {
  const {
    workspace = "fixture",
    connected = true,
    replaying,
    active = false,
  } = options;
  const { draft, edit } = useWindowDrafts(
    workspace,
    "fixture-runner",
    conversation,
  );
  return h(
    "div",
    null,
    h("output", null, draft),
    h("textarea", {
      className: "edit-draft",
      onInput: (e: FormEvent<HTMLTextAreaElement>) =>
        edit(e.currentTarget.value),
    }),
    h(ActivityDrawer, {
      workspace,
      conversation,
      language,
      active,
      panel: "implementation",
      setPanel: close,
      t: (key) => translate(language, key),
      followup: options.selecting
        ? undefined
        : followupDraft(draft, edit, close),
      api: { connected, replaying, threshold: 80, intervene: command },
      diagram: command,
    }),
  );
}

function verifyAttempts(root: Root, host: HTMLElement, language: Language) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  for (const through of [0, 1, 3]) {
    const c = through
      ? attemptDetails("retry", through)
      : attemptDetails("conflict", 1);
    c.instances = [];
    const address = attemptAddress(c.facts![1]);
    if (!address) throw Error("missing_attempt");
    flushSync(() =>
      root.render(
        h(RecordView, {
          address,
          c,
          t,
          language,
          workspace: "fixture",
          threshold: 80,
          connected: true,
        }),
      ),
    );
    const text = host.querySelector(".desk-doc")?.textContent;
    const sent = `${t("run_dispatch")} #2`;
    if (
      !text ||
      text.includes(t("stepNoDispatch")) !== !through ||
      text.includes(t("workflowUnbound")) !== (through === 1) ||
      text.includes(sent) !== !!through ||
      text.includes(t("workflowUnavailable")) !== (through === 3) ||
      (through === 3 && !text.includes(`${sent} · ${t("run_bound")} #4`))
    )
      throw Error(`attempt_receipt_${through}`);
  }
}

function controls(root: Root, host: HTMLElement, language: Language) {
  let commands = 0,
    closed = 0;
  const command = async () => {
    commands++;
    throw Error("unexpected_command");
  };
  const close = () => {
    closed++;
  };
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const render = (conversation: ConversationUiState, options: Options = {}) => {
    flushSync(() =>
      root.render(
        h(Probe, { conversation, language, options, command, close }),
      ),
    );
    return host.querySelector(".implementation-panel")?.textContent ?? "";
  };
  const button = (label = t("diagramRequest")) =>
    Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === label,
    );
  const text = () => host.querySelector("output")?.textContent;
  function edit(value: string) {
    const input = host.querySelector<HTMLTextAreaElement>(".edit-draft")!;
    input.value = value;
    flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true })));
    if (text() !== value)
      throw Error(`report_edit_${value.length}_${text()?.length}`);
  }
  function blocked(label: string, occupied = false) {
    const before = text(),
      count = closed;
    const b = button();
    if (
      !b?.disabled ||
      !host.textContent?.includes(
        t(occupied ? "followupOccupied" : "followupUnavailable"),
      )
    )
      throw Error(`report_enabled_${label}`);
    flushSync(() => b.click());
    if (before !== text() || count !== closed || commands)
      throw Error(`report_overwrite_${label}`);
  }
  return {
    t,
    render,
    text,
    edit,
    button,
    blocked,
    counts: () => [commands, closed].join(),
  };
}

type Controls = ReturnType<typeof controls>;
function verifyReports({ render, t, button, blocked }: Controls) {
  const { state, report } = evidenceFixture();
  const retries = t("diagramRetry");
  const native = render(nativeReportFixture().before);
  if (
    !native.includes(t("diagramRetryUnknown")) ||
    native.includes(`${retries} 0`)
  )
    throw Error("report_unknown_retries");
  for (const uncertain of [true, false]) {
    const text = render(evidenceFixture(uncertain).state);
    if (
      !text.includes(`${retries} ${uncertain ? 0 : 1}`) ||
      text.includes(t("diagramRetryUnknown"))
    )
      throw Error("report_verified_retries");
  }
  for (const c of [
    { ...state, workflows: [] },
    { ...state, implementations: [{ ...report, retries: 99 }] },
  ]) {
    const text = render(c);
    if (!text.includes(t("diagramRecordMissing")) || text.includes(retries))
      throw Error("report_unverified_retries");
    blocked("missing");
  }
  for (const implementations of [
    [report, { ...report }],
    [{ ...report, sessionId: "other" }],
  ]) {
    const text = render({ ...state, implementations });
    if (button() || !text.includes(t("deskLost")))
      throw Error("report_ambiguous");
  }
  for (const options of [
    { active: true },
    { connected: false },
    { replaying: true },
    { selecting: true },
    { workspace: "elsewhere" },
  ]) {
    render(state, options);
    blocked(Object.keys(options)[0]);
  }
  for (const change of [
    { historyReadOnly: true },
    { selectionBlocked: true },
    { turnStatus: "start_unknown" as const },
    { threadId: undefined },
  ]) {
    render({ ...state, ...change });
    blocked(Object.keys(change)[0]);
  }
}

function verifyDraft({
  render,
  text,
  t,
  edit,
  button,
  blocked,
  counts,
}: Controls) {
  const { state, report } = evidenceFixture();
  render(state);
  for (const value of [
    "/plan",
    "/corax orchestrate ",
    "  ",
    "already editing",
  ]) {
    edit(value);
    blocked("occupied", true);
  }
  edit("");
  const b = button();
  if (!b || b.disabled) throw Error("report_unavailable");
  flushSync(() => b.click());
  const expected = `${t("diagramDraft")} · ${t("diagramVersion")} ${report.createdAt} · report · check.js:1 · entry · ffffffffffff · #1`;
  if (text() !== expected || counts() !== "0,1")
    throw Error("report_reference");
  const later = {
    ...report,
    id: "later",
    createdAt: new Date(71000).toISOString(),
  };
  render({ ...state, implementations: [report, later] });
  blocked("version", true);
  if (text() !== expected) throw Error("report_version");
  edit(expected + "\nmore");
  render({ ...state, sessionId: "other", implementations: [] });
  if (text() !== "") throw Error("report_leak");
  edit("other");
  render(state);
  if (text() !== expected + "\nmore" || counts() !== "0,1")
    throw Error("report_return");
}

type Wait = (key: string, predicate: () => boolean) => Promise<void>;

async function verifyFeedback(
  { render, text, t, edit, button, counts }: Controls,
  wait: Wait,
) {
  const { state, report } = evidenceFixture();
  const location = ` · ${t("diagramVersion")} ${report.createdAt} · report · check.js:1 · entry · ffffffffffff · #1`;
  const accepted = { id: report.id, node: 0, decision: "accepted" } as const;
  const missing = { ...accepted, decision: "missing" } as const;
  const saved = { ...state, opinions: [missing] };
  const request = (expected: string, count: string) => {
    edit("");
    flushSync(() => button()!.click());
    if (
      text() !== expected + location ||
      counts() !== count ||
      delegationIntent(text()!, { mode: "auto" }) !== "native"
    )
      throw Error("report_feedback_draft");
  };
  render({
    ...state,
    opinions: [{ ...missing, id: "prior" }, { ...missing, node: 1 }, accepted],
  });
  request(t("diagramDraft_accepted"), "0,2");
  render(saved);
  if (text() !== t("diagramDraft_accepted") + location)
    throw Error("report_feedback_replaced_edit");
  request(t("diagramDraft_missing"), "0,3");
  // The command double rejects the change. The last saved opinion is still
  // visible, but the new draft must not speak for either choice.
  flushSync(() => button(t("diagram_accepted"))!.click());
  await wait("report_review_failure", () => !!button(t("diagramDismiss")));
  if (button(t("diagram_missing"))?.getAttribute("aria-pressed") !== "true")
    throw Error("report_feedback_unconfirmed");
  request(t("diagramDraft"), "1,4");
}

export async function verifyReportFollowup(wait: Wait) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      verifyAttempts(root, host, language);
      const ui = controls(root, host, language);
      verifyReports(ui);
      verifyDraft(ui);
      await verifyFeedback(ui, wait);
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
