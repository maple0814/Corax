import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { Implementation, CoraxCommandResult } from "@corax/protocol";
import { initialConversationState } from "../src/app/conversation-state.js";
import {
  ImplementationPanel,
  type DiagramApi,
} from "../src/features/workbench/ImplementationPanel.js";
import type { Instance } from "../src/features/workbench/agent-projection.js";
import { translate } from "../src/i18n/index.js";
import { nativeReportFixture } from "./native-report-fixture.js";
import { chooseDropdown, dropdownOptions } from "./dropdown-window.js";

export async function verifyNativeBasis(
  a: Implementation,
  b: Implementation,
  wait: (key: string, predicate: () => unknown) => Promise<void>,
) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const one = (s: string) => host.querySelector<HTMLButtonElement>(s);
  const basis = () => one(".diagram-basis .ui-select");
  const version = () => one(".diagram-version");
  const submit = () => one(".implementation-panel > button");
  const { sessionId } = a;
  const row = (turn: string, start: number): Instance => ({
    key: `main:${turn}`,
    root: `main:${turn}`,
    role: "main",
    thread: "native",
    turn,
    model: "same",
    state: "completed",
    firstSeq: start,
    nativeReceipt: { start, end: start + 3 },
    start: a.createdAt,
    end: a.createdAt,
    updated: a.createdAt,
  });
  const first = row("first", 1),
    second = row("second", 7);
  const versions: Implementation[] = [
    { ...a, basis: "first", source: "native" },
    { ...b, basis: "second", source: "native" },
  ];
  const rows: Instance[] = [
    first,
    second,
    { ...row("api", 12), api: true },
    {
      ...row("compact", 14),
      nativeReceipt: { start: 14, end: 15, compact: true },
    },
    { ...row("open", 16), end: undefined, state: "running" },
    { ...row("child", 18), role: "child" },
    row("duplicate", 20),
    row("duplicate", 24),
  ];
  let calls = 0,
    release: ((reply: CoraxCommandResult) => void) | undefined;
  const api: DiagramApi = async (cmd) => {
    ++calls;
    if (
      cmd.type !== "diagram.generate" ||
      cmd.basis !== "first" ||
      cmd.sessionId !== sessionId ||
      cmd.nativeRange?.start !== 1 ||
      cmd.nativeRange.end !== 4 ||
      release
    )
      throw Error("native_range_request");
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      const t = (k: Parameters<typeof translate>[1]) => translate(language, k);
      const show = (
        instances = rows,
        reports = versions,
        busy = false,
        connected = true,
      ) =>
        flushSync(() =>
          root.render(
            h(ImplementationPanel, {
              key: language,
              conversation: {
                ...initialConversationState,
                sessionId,
                threadId: "root",
                instances,
                implementations: reports,
              },
              t,
              language,
              busy,
              api: connected ? api : undefined,
            }),
          ),
        );
      const { before: interrupted, after: clipped } = nativeReportFixture();
      const saved = interrupted.implementations![0];
      const showTrace = (state: typeof interrupted) =>
        flushSync(() =>
          root.render(
            h(ImplementationPanel, {
              key: `receipt-${language}`,
              conversation: state,
              t,
              language,
              busy: false,
            }),
          ),
        );
      interrupted.instances![0].state = saved.status = "interrupted";
      interrupted.activities.find(
        (a) => a.execution?.itemId === "tool-0",
      )!.execution!.truncated = true;
      saved.changes = 1;
      saved.files = [
        { path: "guard.js", digest: "d".repeat(64), step: null, evidence: 8 },
      ];
      showTrace(interrupted);
      const later = () =>
        host.querySelector(".diagram-test-later")?.textContent;
      if (
        !later()?.includes(t("diagramTestLaterFiles")) ||
        !later()?.includes("#8 · guard.js")
      )
        throw Error("test_change_order");
      const trace = () =>
        host.querySelector<HTMLDetailsElement>(".diagram-test-trace");
      if (
        !host.innerText.includes(
          t("diagramTestTurnStopped").replace(
            "{status}",
            t("instance_interrupted"),
          ),
        ) ||
        !trace()?.innerText.includes("#4 · verify.test.js") ||
        trace()?.open
      )
        throw Error("test_trace_interruption");
      trace()!.querySelector("summary")!.click();
      await wait(
        "test_trace_open",
        () => trace()?.open && trace()?.innerText.includes("first-only"),
      );
      if (
        !trace()?.innerText.includes(t("activityTruncated")) ||
        !trace()?.innerText.includes("node --test verify.test.js")
      )
        throw Error("test_trace_command");
      showTrace(clipped);
      if (
        trace() ||
        host.textContent?.includes("first-only") ||
        !later()?.includes("#8 · guard.js") ||
        !host.innerText.includes(t("diagramTestMissing"))
      )
        throw Error("test_trace_clipped");
      show();
      if (later() || !host.textContent?.includes(t("diagramSnapshotScope")))
        throw Error("native_snapshot_scope");
      const before = calls;
      const options = dropdownOptions(basis());
      if (
        options.length !== 3 ||
        options[0].value !== "latest" ||
        !options[1].textContent?.includes("#7–#10") ||
        !options[2].textContent?.includes("#1–#4") ||
        basis()?.getAttribute("aria-label") !== t("diagramBasis")
      )
        throw Error("native_range_choices");
      chooseDropdown(basis(), options[2].value!);
      if (
        !host.textContent?.includes(t("diagramScopeNote")) ||
        version()?.value !== b.id
      )
        throw Error("native_range_scope");
      show(rows, versions, true);
      if (!submit()?.disabled) throw Error("native_range_busy");
      show(rows, versions, false, false);
      if (!submit()?.disabled) throw Error("native_range_offline");
      show([second]);
      if (
        !submit()?.disabled ||
        !host.textContent?.includes(t("diagramMissingTurn"))
      )
        throw Error("native_range_missing");
      show();
      const start = async () => {
        submit()!.click();
        await wait(
          "range_request",
          () => release && submit()?.disabled && basis()?.disabled,
        );
      };
      const finish = async (id = a.id, basis = "first") => {
        release!({
          ok: true,
          sessionId,
          diagramSnapshot: { id, basis, createdAt: a.createdAt },
        });
        release = undefined;
        await wait("range_settle", () => submit()?.disabled === false);
      };
      await start();
      await finish();
      if (version()?.value !== a.id) throw Error("native_range_dedup");
      await start();
      chooseDropdown(version(), b.id);
      await finish();
      if (version()?.value !== b.id) throw Error("native_range_user_choice");
      await start();
      await finish(a.id, "wrong");
      if (
        !host.textContent?.includes(t("diagramSnapshotMissing")) ||
        version()?.value !== b.id
      )
        throw Error("native_range_foreign");
      await start();
      show(rows, [versions[1]]);
      await finish();
      if (
        !host.textContent?.includes(t("diagramSnapshotMissing")) ||
        version()?.value === b.id
      )
        throw Error("native_range_trimmed");
      show();
      if (version()?.value !== a.id || calls !== before + 4)
        throw Error("native_range_replay");
    }
  } finally {
    release?.({ ok: false });
    root.unmount();
    host.remove();
  }
}
