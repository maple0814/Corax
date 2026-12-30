import { dropdownOptions } from "./dropdown-window.js";
// Loaded only by the isolated debug WebView. Commands end at the deferred
// callback below. No connection to the desktop Runner or installed providers.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { AttemptCommand } from "@corax/protocol";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import { useRunStop } from "../src/app/use-run-stop.js";
import { StopRunner, reply as success, deny } from "./run-stop-runner.js";
import { retryFixture } from "./workflow-retry-fixture.js";
import { verifyAttemptDetails } from "./attempt-detail-window.js";
import { verifyInstanceTools } from "./instance-tools-window.js";
import { AgentMonitor } from "../src/features/workbench/AgentMonitor.js";
import { translate, type Language } from "../src/i18n/index.js";

export async function verifyInterventions(
  waitForDom?: () => Promise<void>,
  coverage: "unsupported-message" | "full" = "full",
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let conversation = retryFixture(5);
  const pending: {
    command: AttemptCommand;
    reply: (v: boolean) => void;
    fail: () => void;
  }[] = [];
  let selected = "run:a:1";
  const runner = new StopRunner();
  runner.command = async (command) => {
    if (command.type !== "attempt.stop" && command.type !== "attempt.retry")
      throw Error("unexpected_command");
    return new Promise((resolve, reject) => {
      pending.push({
        command,
        reply: (ok) => resolve(ok ? { ...success, sessionId: "s" } : deny),
        fail: () => reject(new Error("disconnected")),
      });
    });
  };
  type ProbeProps = {
    connected: boolean;
    language: Language;
    contextOnly: boolean;
    visible: boolean;
  };
  function Probe({ connected, language, contextOnly, visible }: ProbeProps) {
    const controls = useRunStop(
      runner,
      conversation,
      runner.workspace,
      runner.instanceId,
      connected,
    );
    if (!visible) return null;
    return createElement(AgentMonitor, {
      conversation: controls.view,
      contextOnly,
      selected,
      language,
      t: (key) => translate(language, key),
      select: (key) => {
        selected = key;
        render();
      },
      api: {
        connected,
        threshold: 80,
        steer: async () => {
          throw Error("unexpected_steer");
        },
        intervene: (command) => controls.intervene(conversation, command),
      },
    });
  }
  const render = (
    connected = true,
    language: Language = "zh-CN",
    contextOnly = false,
    visible = true,
  ) =>
    root.render(
      createElement(Probe, { connected, language, contextOnly, visible }),
    );
  const frame =
    waitForDom ??
    (() =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ));
  const actions = () =>
    host.querySelectorAll<HTMLButtonElement>(".attempt-actions button");
  const alert = () => host.querySelector('[role="alert"]');
  const select = async (n: number) => {
    host.querySelectorAll<HTMLButtonElement>(".instance-entry")[n].click();
    await frame();
  };
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      // Assert the committed language, independent of WebView frame throttling.
      flushSync(() => render(true, language));
      await frame();
      if (
        !host.textContent?.includes(
          translate(language, "instanceObservationScope"),
        )
      )
        throw new Error("monitor_scope_disclosure");
      const labels = Array.from(actions(), (button) =>
        button.textContent?.trim(),
      );
      if (
        labels.length !== 2 ||
        labels[0] !== translate(language, "stop") ||
        labels[1] !== translate(language, "instanceRestart") ||
        !host
          .querySelector(".instance-detail")
          ?.textContent?.includes(translate(language, "instanceLimits"))
      )
        throw new Error("steering_unavailable");
      const original = conversation;
      conversation = structuredClone(original);
      const row = conversation.instances?.find((x) => x.key === selected);
      const step = conversation.plans?.at(-1)?.revision.draft.steps[0];
      if (!row?.fact || !step) throw Error("steer_fixture");
      step.executorProfileId = "codex";
      row.fact.steer = true;
      row.fact.identity = "0.177.4";
      flushSync(() => render(true, language));
      const field = host.querySelector<HTMLInputElement>(
        ".attempt-steering input",
      );
      if (
        !field ||
        !field.labels?.[0]?.textContent?.includes(
          translate(language, "steerLabel"),
        ) ||
        !host.textContent?.includes(translate(language, "steerSend")) ||
        !host.querySelector(".attempt-steering button:disabled")
      )
        throw Error("steer_label");
      row.steering = "pending";
      flushSync(() => render(false, language));
      if (
        !host.textContent?.includes(translate(language, "steerUnknown")) ||
        host.querySelector(".attempt-steering input")
      )
        throw Error("steer_offline");
      row.steering = "accepted";
      flushSync(() => render(true, language));
      if (
        !host.textContent?.includes(translate(language, "steerAccepted")) ||
        actions().length !== 2
      )
        throw Error("steer_receipt");
      conversation = original;
      flushSync(() => render(true, language));
    }
    if (coverage === "unsupported-message") return;
    render();
    await frame();
    const quickStop = host.querySelector<HTMLButtonElement>(
      ".instance-entry-stop",
    );
    if (
      !quickStop ||
      quickStop.getAttribute("aria-label") !==
        `${translate("zh-CN", "stopAttempt")}: ${quickStop.parentElement?.querySelector("strong")?.textContent}`
    )
      throw new Error("missing_quick_stop");
    quickStop.click();
    actions()[1].click();
    await frame();
    if (
      pending.length !== 1 ||
      !actions()[0].disabled ||
      !actions()[1].disabled
    )
      throw new Error("duplicate_action");
    await select(1);
    actions()[1].click();
    await frame();
    if (
      pending.map((x) => `${x.command.stepId}:${x.command.type}`).join() !==
      "a:attempt.stop,b:attempt.retry"
    )
      throw new Error("action_target");
    pending[1].reply(false);
    await frame();
    if (alert()?.textContent !== translate("zh-CN", "runRefused"))
      throw new Error("no_refusal");
    pending[0].reply(true);
    await frame();
    if (!alert()) throw new Error("lost_refusal");
    await select(0);
    if (
      alert() ||
      !actions()[0].disabled ||
      !actions()[1].disabled ||
      !host.textContent?.includes(translate("zh-CN", "instanceActionAccepted"))
    )
      throw new Error("attempt_accepted_unlocked");
    actions()[0].click();
    await select(1);
    actions()[0].click();
    if (Number(pending.length) !== 3) throw new Error("attempt_refused_retry");
    render(true, "zh-CN", false, false);
    await frame();
    if (actions().length) throw Error("attempt_panel_alive");
    pending[2].fail();
    await frame();
    render();
    await frame();
    if (
      alert()?.textContent !== translate("zh-CN", "instanceActionUnknown") ||
      !actions()[0].disabled ||
      !actions()[1].disabled
    )
      throw new Error("lost_failure");
    actions()[0].click();
    render(false);
    await frame();
    if (actions().length) throw new Error("offline_action");
    render(true, "en-US");
    await frame();
    if (
      alert()?.textContent !== translate("en-US", "instanceActionUnknown") ||
      !actions()[0].disabled
    )
      throw new Error("old_connection");
    actions()[1].click();
    if (
      pending.map((x) => x.command.type).join() !==
      "attempt.stop,attempt.retry,attempt.stop"
    )
      throw new Error("new_connection_duplicate");
    await select(0);
    if (alert() || !actions()[0].disabled)
      throw new Error("attempt_sibling_lock");
    const beforeReporter = pending.length;
    const now = new Date().toISOString();
    const reviewer = {
      version: 1,
      kind: "reporter",
      phase: "bound",
      runId: "previous",
      revisionId: "older",
      hash: "2".repeat(64),
      model: "fixture-summary",
      nativeThread: "observer",
      nativeTurn: "last",
    } as const;
    selected = "reporter:previous";
    conversation.instances!.push({
      key: selected,
      role: "reporter",
      reporter: reviewer,
      state: "running",
      start: now,
      updated: now,
      model: reviewer.model,
      thread: reviewer.nativeThread,
      turn: reviewer.nativeTurn,
      usage: { input: 10, window: 40, total: 75 },
      sampled: now,
    });
    render();
    await frame();
    const detail = () => host.querySelector(".instance-detail")?.textContent;
    if (
      actions().length ||
      !detail()?.includes(translate("zh-CN", "reporterInput")) ||
      !detail()?.includes("fixture-summary") ||
      host.querySelector("meter")?.value !== 25
    )
      throw new Error("reporter_lost");
    render(false);
    await frame();
    if (
      actions().length ||
      host.querySelector("meter") ||
      !detail()?.includes(translate("zh-CN", "contextStale")) ||
      !detail()?.includes("75")
    )
      throw new Error("reporter_stale");
    render();
    await frame();
    if (
      actions().length ||
      pending.length !== beforeReporter ||
      host.querySelector("meter")?.value !== 25
    )
      throw new Error("reporter_control");
    const instances = conversation.instances!;
    const reporter = instances.find((x) => x.key === selected)!;
    for (const language of ["zh-CN", "en-US"] as const) {
      const marker = translate(language, "contextAlertLabel");
      const alertText = translate(language, "contextAlerts")
        .replace("{threshold}", "80")
        .replace("{count}", "1");
      const count = () =>
        host.querySelector('.context-alert-count[role="status"]');
      selected = "run:a:1";
      reporter.usage = { input: 7999, window: 10000, total: 12000 };
      render(true, language);
      await frame();
      if (
        count() ||
        !host.querySelector('.instance-entry[aria-pressed="true"]')
      )
        throw new Error("context_alert_early");
      reporter.usage = { input: 8000, window: 10000, total: 20000 };
      render(true, language);
      await frame();
      const status = count();
      const marked = Array.from(
        host.querySelectorAll(".instance-entry"),
      ).filter((entry) => entry.textContent?.includes(marker));
      if (
        status?.textContent !== alertText ||
        marked.length !== 1 ||
        !marked[0].textContent?.includes("fixture-summary") ||
        marked[0].getAttribute("aria-pressed") !== "false"
      )
        throw new Error("context_alert_other");
      const edits = new MutationObserver(() => {
        changed = true;
      });
      let changed = false;
      edits.observe(status, {
        subtree: true,
        characterData: true,
        childList: true,
      });
      try {
        reporter.usage = { input: 9950, window: 10000, total: 30000 };
        render(true, language, true);
        await frame();
        const choice = host.querySelector<HTMLButtonElement>(".ui-select");
        if (
          choice?.value !== selected ||
          !dropdownOptions(choice)
            .find((option) => option.value === reporter.key)
            ?.textContent?.startsWith(marker) ||
          count() !== status ||
          changed ||
          status.textContent !== alertText
        )
          throw new Error("context_alert_repeat");
        selected = reporter.key;
        render(true, language, true);
        await frame();
        if (
          changed ||
          host.querySelector("meter")?.value !== 99 ||
          !detail()?.includes(translate(language, "contextAlert")) ||
          host.querySelectorAll('[role="status"]').length !== 1
        )
          throw new Error("context_alert_detail");
      } finally {
        edits.disconnect();
      }
      render(false, language);
      await frame();
      if (
        count() ||
        host.querySelector("meter") ||
        pending.length !== beforeReporter
      )
        throw new Error("context_alert_stale");
    }
    reporter.usage = { input: 10, window: 40, total: 75 };
    const capacity = (language: Language) =>
      translate(language, "instanceCapacity").replace("{limit}", "256");
    const addEnded = () =>
      instances.push({
        key: `archived-${instances.length}`,
        role: "main",
        state: "completed",
        start: now,
        updated: now,
        end: now,
      });
    while (instances.length < 255) addEnded();
    render();
    await frame();
    if (host.textContent?.includes(capacity("zh-CN")))
      throw new Error("capacity_early");
    addEnded();
    for (const language of ["zh-CN", "en-US"] as const) {
      for (const contextOnly of [false, true]) {
        render(true, language, contextOnly);
        await frame();
        if (
          !Array.from(host.querySelectorAll('[role="status"]')).some(
            (node) => node.textContent === capacity(language),
          ) ||
          !detail()?.includes("fixture-summary") ||
          (contextOnly &&
            dropdownOptions(host.querySelector(".ui-select")).length !== 256) ||
          pending.length !== beforeReporter
        )
          throw new Error("capacity_selection");
      }
    }
    const original = retryFixture(5);
    selected = "run:a:1";
    conversation = conversationReducer(original, {
      type: "runner_event",
      event: {
        version: 1,
        type: "run.fact",
        sessionId: "s",
        threadId: "root",
        occurredAt: now,
        seq: original.lastSequence + 1,
        eventId: "monitor-gap",
        payload: {
          ...original.facts![1],
          index: 6,
          state: "intent",
          file: "unconfirmed-file.js",
          sha256: "1".repeat(64),
        },
      },
    });
    for (const language of ["zh-CN", "en-US"] as const) {
      for (const context of [false, true]) {
        render(true, language, context);
        await frame();
        if (
          actions().length ||
          !detail()?.includes("first one") ||
          !host.textContent?.includes(
            translate(language, "workflow_incomplete"),
          ) ||
          host.textContent.includes("unconfirmed-file.js") ||
          pending.length !== beforeReporter
        )
          throw new Error("monitor_gap_controls");
      }
    }
    // This fixture checks committed content, outside all latency samples.
    await verifyAttemptDetails(host, async (state, key, language, context) => {
      conversation = state;
      selected = key;
      flushSync(() => render(true, language, context));
    });
    verifyInstanceTools(host, (state, key, language, context, connected) => {
      conversation = state;
      selected = key;
      flushSync(() => render(connected, language, context));
    });
    if (pending.length !== beforeReporter)
      throw new Error("attempt_detail_action");
  } finally {
    root.unmount();
    host.remove();
  }
}
