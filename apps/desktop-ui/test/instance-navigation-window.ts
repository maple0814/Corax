import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { ActivityDrawer } from "../src/components/ActivityDrawer.js";
import { DeskContext, useSessionDesk } from "../src/features/desk/use-desk.js";
import { translate, type Language } from "../src/i18n/index.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";
import { retryFixture } from "./workflow-retry-fixture.js";

function Probe({
  conversation,
  language,
  connected = false,
}: {
  conversation: ConversationUiState;
  language: Language;
  connected?: boolean;
}) {
  const desk = useSessionDesk("fixture", conversation);
  return h(
    DeskContext.Provider,
    { value: desk },
    h(ActivityDrawer, {
      workspace: "fixture",
      conversation,
      language,
      t: (key) => translate(language, key),
      active: false,
      panel: desk.panel ?? "workflow",
      setPanel: desk.setPanel,
      api: {
        connected,
        threshold: 80,
        intervene: () => {
          throw Error("focus_command");
        },
      },
    }),
  );
}

export function verifyInstanceNavigation() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;inset:0;width:960px;height:460px;z-index:20";
  document.body.append(host);
  const root = createRoot(host);
  const one = (selector: string) => host.querySelector<HTMLElement>(selector);
  const click = (selector: string) => {
    const button = one(selector);
    if (!button) throw Error("focus_control");
    flushSync(() => button.click());
  };
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      const { state } = artifactAttemptFixture();
      const stamp = "2026-12-26T00:00:00Z";
      const rows = Array.from({ length: 24 }, (_, i) => ({
        key: `main:turn-${i}`,
        thread: `other-${i}`,
        turn: `turn-${i}`,
        firstSeq: 100 + i,
        role: "main" as const,
        model: "same",
        start: stamp,
        updated: stamp,
        state: "running" as const,
      }));
      const conversation = {
        ...state,
        instances: [...rows, ...state.instances!],
      };
      const render = (value: ConversationUiState) =>
        flushSync(() =>
          root.render(h(Probe, { conversation: value, language })),
        );
      render(conversation);
      click(".workflow-node summary");
      for (const [selector, receipt] of [
        ['.workflow-attempt button[aria-label$="#7"]', "first one"],
        [".diagram-receipt button", "second two"],
      ]) {
        click(selector);
        const viewport = one(".panel-scroll")!;
        const detail = one(".instance-detail");
        const binding = one(".instance-detail > small");
        if (
          !detail ||
          !binding ||
          binding.textContent !== receipt ||
          host.querySelectorAll(".instance-entry").length < rows.length ||
          viewport.clientHeight < 100 ||
          viewport.scrollHeight <= 2 * viewport.clientHeight
        )
          throw Error("focus_target");
        const box = viewport.getBoundingClientRect(),
          line = binding.getBoundingClientRect();
        if (line.top < box.top || line.bottom > box.bottom)
          throw Error("focus_outside_viewport");
        if (document.activeElement !== detail)
          throw Error("focus_not_on_detail");
        const reader = one(".instance-entry")!;
        reader.focus({ preventScroll: true });
        viewport.scrollTop = 0;
        viewport.dispatchEvent(new Event("scroll"));
        render(structuredClone(conversation));
        if (document.activeElement !== reader || viewport.scrollTop !== 0)
          throw Error("focus_stolen_on_update");
        click('[data-panel="implementation"]');
      }
      click('[data-panel="agents"]');
      if (
        one(".panel-scroll")!.scrollTop !== 0 ||
        one(".instance-detail") === document.activeElement
      )
        throw Error("focus_stolen_on_tab");
      flushSync(() => root.render(null));

      const showRetry = (through: number) => {
        const conversation = retryFixture(through);
        const sibling = conversation.instances!.find(
          (x) => x.turn === "other",
        )!;
        sibling.usage = { input: 15, window: 60, total: 90 };
        sibling.sampled = sibling.updated;
        flushSync(() =>
          root.render(h(Probe, { conversation, language, connected: true })),
        );
      };
      const reading = () =>
        host.querySelector(".instance-detail meter") as HTMLMeterElement | null;
      const selected = () =>
        host.querySelector<HTMLButtonElement>(".agent-monitor > .ui-select")
          ?.value;
      showRetry(8);
      click('[data-panel="agents"]');
      if (
        one(".instance-detail > small")?.textContent !== "sibling other" ||
        !one('.instance-entry[aria-pressed="true"]')?.textContent?.includes(
          " · b · ",
        ) ||
        reading()?.value !== 25
      )
        throw Error("running_default_row");
      click('[data-panel="context"]');
      if (selected() !== "run:b:1" || reading()?.value !== 25)
        throw Error("running_default_context");
      click('[data-panel="agents"]');
      const retry = [
        ...host.querySelectorAll<HTMLButtonElement>(".instance-entry"),
      ].find((entry) =>
        entry.textContent?.includes(translate(language, "stepAwaitingBinding")),
      );
      if (!retry) throw Error("running_missing_retry");
      flushSync(() => retry.click());
      if (reading() || one(".attempt-actions"))
        throw Error("running_retry_leak");
      click('[data-panel="context"]');
      if (selected() !== "run:a:2" || reading())
        throw Error("running_ignored_choice");
      showRetry(9);
      if (
        selected() !== "run:a:2" ||
        one(".instance-detail > small")?.textContent !== "second two" ||
        reading()
      )
        throw Error("running_retry_binding");
      flushSync(() => root.render(null));
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
