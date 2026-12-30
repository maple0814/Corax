import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { AttemptCommand } from "@corax/protocol";
import { TaskStrip } from "../src/components/TaskStrip.js";
import { planLocksComposer } from "../src/features/workbench/plan-composer.js";
import { useRunStop } from "../src/app/use-run-stop.js";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import { ActivityDrawer } from "../src/components/ActivityDrawer.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { translate, type Language } from "../src/i18n/index.js";
import { StopRunner, reply } from "./run-stop-runner.js";
import { retryFixture } from "./workflow-retry-fixture.js";

// Use a connection local to this drawer. No intervention reaches the host Runner.
export async function verifyInterventionSelection() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("intervention_scope");
  for (const language of ["zh-CN", "en-US"] as const)
    for (const retry of [true, false]) await check(language, retry);
}

async function check(language: Language, retry: boolean) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const sent: AttemptCommand[] = [];
  const runner = new StopRunner();
  let release!: () => void;
  runner.command = async (cmd) => {
    if (cmd.type !== "attempt.stop" && cmd.type !== "attempt.retry")
      throw Error("intervention_command");
    sent.push(cmd);
    if (sent.length === 1)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return { ...reply, sessionId: "s" };
  };
  const prefs = {
    ...defaultPreferences,
    general: { ...defaultPreferences.general, showEndedAgents: !retry },
  };
  let state = retryFixture(5);
  function Probe({ connected }: { connected: boolean }) {
    const controls = useRunStop(
      runner,
      state,
      runner.workspace,
      runner.instanceId,
      connected,
    );
    return h(
      PreferencesContext.Provider,
      { value: prefs },
      h(TaskStrip, {
        t: (key) => translate(language, key),
        instances: controls.view.instances,
        connected,
        plans: controls.view.plans,
        onOpen: () => {
          throw Error("intervention_open");
        },
      }),
      h(ActivityDrawer, {
        workspace: runner.workspace,
        conversation: controls.view,
        panel: "agents",
        setPanel: () => {
          throw Error("intervention_panel");
        },
        active: true,
        language,
        t: (key) => translate(language, key),
        api: {
          connected,
          threshold: 80,
          intervene: (cmd) => controls.intervene(state, cmd),
        },
      }),
    );
  }
  const render = (connected = true) =>
    flushSync(() => root.render(h(Probe, { connected })));
  const detail = () =>
    host.querySelector(".instance-detail > small")?.textContent;
  const buttons = () => [
    ...host.querySelectorAll<HTMLButtonElement>(".attempt-actions button"),
  ];
  const listStops = () => [
    ...host.querySelectorAll<HTMLButtonElement>(".instance-entry-stop"),
  ];
  const select = (step: string, number: number) => {
    const label = translate(language, "workflowAttempt").replace(
      "{number}",
      String(number),
    );
    const row = [
      ...host.querySelectorAll<HTMLButtonElement>(".instance-entry"),
    ].find((button) =>
      button.textContent?.includes(` · ${step} · ${label} · `),
    );
    if (!row) throw Error("intervention_missing_row");
    flushSync(() => row.click());
  };
  try {
    render();
    if (
      detail() !== "first one" ||
      buttons().length !== 2 ||
      listStops().length !== 2 ||
      listStops().some(
        (button) =>
          button.getAttribute("aria-label") !==
          `${translate(language, "stopAttempt")}: ${button.parentElement?.querySelector("strong")?.textContent}`,
      ) ||
      listStops()[0]?.getAttribute("aria-label") !==
        `${translate(language, "stopAttempt")}: ${host.querySelector(".instance-detail")?.getAttribute("aria-label")}`
    )
      throw Error("intervention_initial");
    flushSync(() => (retry ? buttons()[1].click() : listStops()[0]?.click()));
    const [cmd] = sent;
    if (
      sent.length !== 1 ||
      cmd.sessionId !== "s" ||
      cmd.runId !== "run" ||
      cmd.stepId !== "a" ||
      cmd.attempt !== 1 ||
      cmd.type !== (retry ? "attempt.retry" : "attempt.stop")
    )
      throw Error("intervention_wrong_target");
    runner.disconnect();
    render(false);
    if (buttons().length) throw Error("intervention_offline");
    await runner.connect();
    render();
    release();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    render();
    if (
      host.querySelector('.attempt-actions [role="alert"]')?.textContent !==
        translate(language, "instanceActionUnknown") ||
      buttons().length !== 2 ||
      buttons().some((b) => !b.disabled)
    )
      throw Error("intervention_late_reply");
    for (const index of retry ? [6, 7, 8, 9] : [6, 7]) {
      if (retry) state = retryFixture(index);
      else {
        const seq = state.lastSequence + 1;
        state = conversationReducer(state, {
          type: "runner_event",
          event: {
            version: 1,
            type: "run.fact",
            seq,
            sessionId: "s",
            threadId: "root",
            eventId: `e${seq}`,
            occurredAt: "2026-12-24T00:00:00Z",
            payload: {
              ...state.facts![1],
              index,
              state: index === 6 ? "stopping" : "cancelled",
              detail: index === 6 ? "stop_requested" : "cancelled",
            },
          },
        });
      }
      render();
      if (
        detail() !== "first one" ||
        buttons().length ||
        sent.length !== 1 ||
        state.runGaps?.length
      )
        throw Error(`intervention_drift_${index}`);
    }
    if (!retry) {
      const active = host.querySelectorAll(".task-chip");
      if (
        active.length !== 1 ||
        !active[0].getAttribute("aria-label")?.includes(" · b · ") ||
        !planLocksComposer(state.plans?.at(-1), [], [], state.facts)
      )
        throw Error("intervention_sibling_hidden");
    }
    select("b", 1);
    if (
      detail() !== "sibling other" ||
      buttons().length !== 2 ||
      buttons().some((b) => b.disabled)
    )
      throw Error("intervention_sibling");
    if (retry) {
      select("a", 2);
      if (detail() !== "second two" || buttons().length !== 1)
        throw Error("intervention_budget");
      flushSync(() => buttons()[0].click());
      if (
        Number(sent.length) !== 2 ||
        sent[1].stepId !== "a" ||
        sent[1].attempt !== 2 ||
        sent[1].type !== "attempt.stop"
      )
        throw Error("intervention_replacement");
    }
  } finally {
    release?.();
    root.unmount();
    host.remove();
  }
}
