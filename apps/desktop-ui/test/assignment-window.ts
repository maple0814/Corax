import { chooseDropdown, dropdownOptions } from "./dropdown-window.js";
import { createElement as h, useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Adjustment, PlanView } from "@corax/protocol";
import { initialConversationState } from "../src/app/conversation-state.js";
import { ActivityDrawer } from "../src/components/ActivityDrawer.js";
import { DeskContext, useSessionDesk } from "../src/features/desk/use-desk.js";
import { PlanReview } from "../src/features/plan/PlanReview.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";
import {
  assignments,
  connectionAssignments,
  returnedAssignment,
} from "./assignment-fixture.js";
import { connectionIds } from "./api-response-fixture.js";

export async function verifyAssignment(frame: () => Promise<void>) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const { original, current } = assignments();
  const replay = returnedAssignment();
  const commands: Adjustment[] = [];
  const t = (key: TranslationKey) => translate("zh-CN", key);
  const one = (s: string) => host.querySelector<HTMLElement>(s);
  function Form({
    plans,
    connected,
    historyReadOnly,
    invalidPlan,
    language = "zh-CN",
  }: {
    plans: PlanView[];
    connected: boolean;
    historyReadOnly: boolean;
    invalidPlan: boolean;
    language?: "zh-CN" | "en-US";
  }) {
    const t = (key: TranslationKey) => translate(language, key);
    const conversation = {
      ...initialConversationState,
      sessionId: "s",
      threadId: "root",
      plans,
      executorReturn:
        plans === replay.plans ? replay.executorReturn : undefined,
      historyReadOnly,
      invalidPlan,
    };
    const desk = useSessionDesk("fixture", conversation);
    useLayoutEffect(() => desk.setPanel("workflow"), [desk.setPanel]);
    return h(
      DeskContext.Provider,
      { value: desk },
      h(ActivityDrawer, {
        workspace: "fixture",
        t,
        language,
        conversation,
        panel: desk.panel,
        setPanel: desk.setPanel,
        active: false,
        api: {
          connected,
          threshold: 80,
          intervene: () => {
            throw new Error("assignment_intervene");
          },
        },
        adjust: async (command) => {
          commands.push(command);
          return true;
        },
      }),
      h(PlanReview, {
        t,
        view: plans.at(-1)!,
        plans,
        disabled: true,
        onReview: async () => {
          throw new Error("assignment_approval");
        },
      }),
    );
  }
  const render = (
    plans: PlanView[],
    connected = true,
    historyReadOnly = false,
    invalidPlan = false,
  ) => {
    flushSync(() =>
      root.render(h(Form, { plans, connected, historyReadOnly, invalidPlan })),
    );
  };
  const selector = ".agent-monitor > .ui-select";
  const revision = () => host.querySelector<HTMLButtonElement>(selector)?.value;
  async function revisit(id: string, whileAway?: PlanView[]) {
    one(".surface-options [data-panel=agents]")!.click();
    await frame();
    if (one(".workflow-node")) throw new Error("assignment_leave");
    if (whileAway) render(whileAway);
    one(".surface-options [data-panel=workflow]")!.click();
    await frame();
    if (revision() !== id) throw new Error("assignment_restore");
  }
  async function choose(selector: string, value: string) {
    const el = one(selector);
    if (!(el instanceof HTMLButtonElement))
      throw new Error("assignment_selector");
    chooseDropdown(el, value);
    await frame();
  }
  try {
    const older = {
      revision: {
        ...original.revision,
        revisionId: "older",
        hash: "3".repeat(64),
      },
    };
    render([older, original]);
    one(".workflow-node summary")!.click();
    await frame();
    await revisit("rev");
    if (!one(".workflow-node[open]")) throw new Error("assignment_bookmark");
    await revisit("next", [older, original, current]);
    if (one(".workflow-node[open]"))
      throw new Error("assignment_stale_expansion");
    render([older, original]);
    await choose(selector, "older");
    await revisit("older", [older, original, current]);
    if (one(".assignment-edit")) throw new Error("assignment_old");
    render([
      { revision: { ...older.revision, hash: "4".repeat(64) } },
      original,
    ]);
    if (
      one(".desk-doc [role=status]")?.textContent !== t("deskLost") ||
      one(".workflow-node")
    )
      throw new Error("assignment_changed_identity");
    one(".desk-doc button")!.click();
    await frame();
    if (revision() !== "rev") throw new Error("assignment_latest");
    render([older, original]);
    await choose(selector, "older");
    await choose(selector, "rev");
    await revisit("rev");
    const nodes = host.querySelectorAll(".workflow-node");
    if (
      nodes.length !== 4 ||
      !nodes[0].querySelector('input[value="last"]:disabled')
    )
      throw new Error("assignment_cycle");
    nodes[2].querySelector("summary")!.click();
    const options = nodes[2].querySelectorAll<HTMLInputElement>(
      "input[type=checkbox]",
    );
    const submit = nodes[2].querySelector<HTMLButtonElement>(
      "button[type=submit]",
    )!;
    if (
      !submit.disabled ||
      options[0].labels?.[0].textContent !== "a · Check" ||
      options[1].labels?.[0].textContent !== "b · Check" ||
      !options[0].checked ||
      options[1].checked ||
      !options[2].disabled
    )
      throw new Error("assignment_names");
    options[0].click();
    options[1].click();
    await frame();
    await choose(".workflow-node[open] .assignment-edit .ui-select", "main");
    submit.click();
    await frame();
    const cmd = commands[0];
    if (
      commands.length !== 1 ||
      cmd.type !== "plan.adjust" ||
      cmd.hash !== original.revision.hash ||
      cmd.revisionId !== "rev" ||
      cmd.sessionId !== "s" ||
      cmd.executor !== "main" ||
      cmd.stepId !== "join" ||
      cmd.dependsOn.join() !== "b"
    )
      throw new Error("assignment_wrong_target");
    render([older, original, current]);
    const diff = one(".assignment-diff")?.textContent;
    if (
      revision() !== "next" ||
      !one(".agent-monitor > small")?.textContent?.includes(
        t("awaitingReview"),
      ) ||
      !host
        .querySelectorAll(".workflow-node")[2]
        ?.querySelector("summary")
        ?.textContent?.includes("b → join · Join") ||
      !diff?.includes("exec · fixture / same · 依赖 a") ||
      !diff.includes("main · fixture / same · 依赖 b") ||
      !one(".plan-sheet")?.textContent?.includes("依赖 · b · Check") ||
      !one(".plan-sheet header")?.textContent?.includes("等待审阅")
    )
      throw new Error("assignment_diff");
    render([older, current], false);
    if (
      one(".assignment-edit, .assignment-diff") ||
      !host.textContent?.includes(t("workflowParentMissing"))
    )
      throw new Error("assignment_missing_parent");
    render([original, current], true, true);
    if (
      one(".assignment-edit") ||
      !one(".assignment-diff") ||
      commands.length !== 1
    )
      throw new Error("assignment_history");
    render(replay.plans!);
    one(".workflow-node summary")!.click();
    await frame();
    const picker = ".workflow-node[open] .assignment-edit .ui-select";
    const optionsAfter = dropdownOptions(one(picker));
    if (
      optionsAfter.length !== 2 ||
      !optionsAfter.some((item) =>
        item.textContent?.includes("codex · fixture / chosen"),
      ) ||
      !optionsAfter.some((item) =>
        item.textContent?.includes("main · fixture / default"),
      ) ||
      !one(".plan-sheet .assignment-diff")?.textContent?.includes("chosen") ||
      [...host.querySelectorAll(".plan-sheet > small, .plan-sheet li")].some(
        (row) => row.textContent?.includes("chosen"),
      )
    )
      throw new Error("assignment_return_menu");
    await choose(picker, "codex");
    one(".workflow-node[open] button[type=submit]")!.click();
    await frame();
    const back = commands.at(-1);
    if (
      commands.slice(1).length !== 1 ||
      back?.revisionId !== "byMain" ||
      back.hash !== "b".repeat(64) ||
      back.stepId !== "a" ||
      back.executor !== "codex" ||
      back.restore !== original.revision.hash
    )
      throw new Error("assignment_return_command");
    render(replay.plans!, true, false, true);
    if (one(".assignment-edit") || !one(".workflow-node"))
      throw new Error("assignment_invalid");

    const pair = connectionAssignments();
    host.style.width = "244px";
    for (const language of ["zh-CN", "en-US"] as const) {
      flushSync(() =>
        root.render(
          h(Form, {
            key: language,
            language,
            plans: [pair.original, pair.current],
            connected: true,
            historyReadOnly: false,
            invalidPlan: false,
          }),
        ),
      );
      const [first, second] = connectionIds.map((id) => `API [${id}]`);
      const compare = (selector: string) => {
        const lines = one(selector)?.querySelectorAll(".assignment-diff p");
        if (
          lines?.length !== 2 ||
          !lines[0].textContent?.includes(first) ||
          !lines[1].textContent?.includes(second) ||
          lines[1].textContent?.includes(first)
        )
          throw new Error("assignment_connection_diff:" + selector);
      };
      compare(".plan-sheet");
      compare(".agent-monitor");
      const sheet = one(".plan-sheet")!;
      if (
        !sheet
          .querySelector(":scope > p:nth-of-type(2)")
          ?.textContent?.includes(first) ||
        !sheet.querySelector(":scope > small")?.textContent?.includes(second) ||
        !sheet.querySelector("li small")?.textContent?.includes(second) ||
        sheet.scrollWidth > sheet.clientWidth + 1
      )
        throw new Error("assignment_connection_review");
      flushSync(() => one(".workflow-node summary")!.click());
      const options = dropdownOptions(one(picker));
      if (
        !options
          .find((x) => x.value === "main")
          ?.textContent?.includes(first) ||
        !options
          .find((x) => x.value === "custom")
          ?.textContent?.includes(second) ||
        !one(".workflow-node[open] p:nth-of-type(2)")?.textContent?.includes(
          second,
        )
      )
        throw new Error("assignment_connection_menu");
      flushSync(() => one(".plan-sheet .desk-link")!.click());
      compare(".desk-doc");
      if (
        !one(".desk-doc > p")?.textContent?.includes(first) ||
        !one(".desk-doc [data-reading=revision] p")?.textContent?.includes(
          second,
        ) ||
        !one(".desk-doc [data-reading=a] small")?.textContent?.includes(
          second,
        ) ||
        commands.slice(2).length
      )
        throw new Error("assignment_connection_record");
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
