// The isolated debug WebView renders only fixed, decoded events. No client or command port.
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  contextOrder,
  contextSources,
  isCoraxEvent,
  type ContextSource,
  type CoraxEvent,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { HistoryDetails } from "../src/components/HistoryDetails.js";
import { ContextSources } from "../src/components/ContextSources.js";
import { ContextInspector } from "../src/features/workbench/ContextInspector.js";
import type { RecordedContext } from "../src/features/workbench/recorded-context.js";
import { verifyLiveReadings } from "./live-readings-window.js";
import { connectionHistory, connectionIds } from "./api-response-fixture.js";
import {
  translate,
  type Language,
  type TranslationKey,
} from "../src/i18n/index.js";

function sourceStates(): RecordedContext {
  const states = [
    ["request", "missing"],
    ["agents", "unavailable"],
    ["standards", "omitted"],
    ["workspace", "included"],
    ["history", "empty"],
  ] as const satisfies readonly [
    ContextSource,
    "included" | "missing" | "unavailable" | "empty" | "omitted",
  ][];
  return {
    bytes: 30,
    tokenEstimate: 8,
    historyThroughSeq: 0,
    fragments: states.map(([source, state]) => ({
      source,
      ...contextSources[source],
      state,
      bytes: state === "included" ? 30 : 0,
      truncated: source === "standards" || source === "workspace",
      redacted: source === "workspace",
      persistBody: false,
    })),
  };
}

function turns(running = false) {
  let state = initialConversationState;
  const emit = (
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
  ) => {
    const seq = state.lastSequence + 1;
    const event = {
      version: 1,
      type,
      payload,
      sessionId: "s",
      threadId: "thread",
      turnId,
      seq,
      eventId: `e${seq}`,
      occurredAt: new Date(seq * 1000).toISOString(),
    };
    if (!isCoraxEvent(event)) throw new Error("source_fixture");
    state = conversationReducer(state, { type: "runner_event", event });
  };
  for (const turn of ["first", "legacy"]) {
    const context = {
      version: 1,
      bytes: turn === "legacy" ? 399 : 400,
      tokenEstimate: 100,
      historyThroughSeq: 0,
      fragments: contextOrder.map((source) => ({
        source,
        ...contextSources[source],
        state: source === "history" ? "empty" : "included",
        bytes: source === "history" ? 0 : 30,
        truncated: turn === "legacy" && source === "memory",
        redacted: false,
        persistBody: false,
      })),
    };
    emit("turn.starting", {
      status: "starting",
      context,
      ...(turn === "first" ? { memoryScopes: ["global", "workspace"] } : {}),
    });
    emit(
      "turn.started",
      { status: "running", source: "native", nativeThread: "thread" },
      turn,
    );
    if (!running || turn !== "legacy")
      emit("turn.completed", { status: "completed" }, turn);
  }
  return state;
}

export async function verifySources(frame: () => Promise<void>) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("fixture_scope");
  const conversation = turns();
  const history = connectionHistory();
  history.emit("session.status", {
    status: "interrupted",
    reason: "runner_restart",
  });
  history.emit(
    "turn.started",
    {
      status: "running",
      main: "codex",
      source: "native",
      nativeThread: "new-native",
      model: "default",
      nativeSelection: { id: "picked-" + "a".repeat(120), effort: "high" },
    },
    "picked",
  );
  history.emit("turn.completed", { status: "completed" }, "picked");
  const settled = history.current();
  history.emit("message.created", {
    role: "user",
    messageId: "lost",
    text: "unconfirmed request",
  });
  history.emit("turn.starting", history.events[0].payload);
  history.emit("session.status", {
    status: "interrupted",
    reason: "runner_restart",
  });
  const pending = history.events
    .slice(-3)
    .reduce(
      (state, event) =>
        conversationReducer(state, { type: "runner_event", event }),
      { ...settled, continuation: "local" } as typeof settled,
    );
  verifyLiveReadings(turns(true));
  const host = document.createElement("div");
  host.style.width = "244px";
  document.body.append(host);
  const root = createRoot(host);
  const check = async (language: Language) => {
    const t = (key: TranslationKey) => translate(language, key);
    const known = `${t("memory_global")} / ${t("memory_workspace")}`;
    const unknown = t("contextScopeUnknown");
    root.render(
      createElement(ContextInspector, {
        language,
        t,
        item: conversation.instances![0],
        connected: true,
        threshold: 80,
      }),
    );
    await frame();
    const panel = host.querySelector<HTMLDetailsElement>(".context-sources")!;
    panel.open = true;
    await frame();
    for (const text of [
      known,
      "AGENTS.md",
      "docs/ENGINEERING_STANDARDS.md",
      t("contextSkillSource"),
      t("contextHistoryEmpty"),
    ])
      if (!panel.textContent?.includes(text)) throw new Error("source_missing");
    if (
      panel.textContent?.includes(unknown) ||
      panel.scrollWidth > panel.clientWidth + 1
    )
      throw new Error("source_width");
    root.render(
      createElement(ContextSources, {
        context: sourceStates(),
        language,
        t,
      }),
    );
    await frame();
    const stateRows = [
      ...host.querySelectorAll<HTMLElement>(".context-sources > div"),
    ];
    const omittedState = stateRows[2]?.querySelector("small")?.textContent;
    const includedState = stateRows[3]?.querySelector("small")?.textContent;
    if (
      stateRows.length !== 5 ||
      !stateRows[0]?.textContent?.includes(t("contextMissing")) ||
      !stateRows[1]?.textContent?.includes(t("contextUnreadable")) ||
      !omittedState?.includes(t("contextOmitted")) ||
      omittedState.includes(t("contextTruncated")) ||
      !includedState?.includes(t("contextTruncated")) ||
      !includedState.includes(t("contextRedacted")) ||
      !stateRows[4]?.textContent?.includes(t("contextHistoryEmpty"))
    )
      throw new Error("source_states");
    root.render(createElement(HistoryDetails, { conversation, language, t }));
    await frame();
    host.querySelectorAll("details").forEach((d) => {
      d.open = true;
    });
    await frame();
    const [latest, earlier] =
      host.querySelectorAll<HTMLDetailsElement>(".run-context");
    if (
      !latest?.textContent?.includes(unknown) ||
      !latest
        .querySelector("summary")
        ?.textContent?.includes(t("runRecipientUnknown")) ||
      !latest.textContent.includes(t("contextTruncated")) ||
      !latest.textContent.includes(
        t("contextEstimateBasis").replace("{bytes}", "399"),
      ) ||
      latest.textContent.includes(known) ||
      !earlier?.textContent?.includes(known) ||
      !earlier.textContent.includes(
        t("contextEstimateBasis").replace("{bytes}", "400"),
      ) ||
      earlier.textContent.includes(unknown) ||
      host.scrollWidth > host.clientWidth + 1
    )
      throw new Error("source_replay");
    root.render(
      createElement(HistoryDetails, {
        conversation: settled,
        language,
        t,
      }),
    );
    await frame();
    const rows = [
      ...host.querySelectorAll<HTMLElement>(".run-context summary"),
    ];
    const expected = [
      [
        t("turnComplete"),
        "Codex",
        "picked-" + "a".repeat(120),
        t("reasoningEffort"),
        "high",
      ],
      [t("runRecovered"), "API", t("apiRequestedConnection"), connectionIds[1]],
      [t("turnComplete"), "Codex", "requested-alias"],
      [
        t("executionError"),
        "API",
        t("apiRequestedConnection"),
        connectionIds[0],
      ],
    ];
    if (
      rows.length !== expected.length ||
      rows.some((row, i) => {
        const text = row.textContent ?? "";
        return (
          !row.getClientRects().length ||
          !text.includes(
            t("instanceFirstEvent").replace("{number}", String(8 - 2 * i)),
          ) ||
          expected[i].some((part) => !text.includes(part)) ||
          connectionIds.some(
            (id) => text.includes(id) !== expected[i].includes(id),
          ) ||
          text.includes("default")
        );
      }) ||
      host.scrollWidth > host.clientWidth + 1
    )
      throw new Error("recent_request_identity");
    root.render(
      createElement(HistoryDetails, { conversation: pending, language, t }),
    );
    await frame();
    host.querySelectorAll("details").forEach((d) => {
      d.open = true;
    });
    await frame();
    const [attempt, completed, recovered] =
      host.querySelectorAll<HTMLElement>(".run-context");
    const title = attempt?.querySelector("summary")?.textContent ?? "";
    if (
      !host
        .querySelector(".recent-runs > summary")
        ?.textContent?.includes(t("recentRequests") + " · 5") ||
      !title.includes(t("runStartUnconfirmed")) ||
      !title.includes(t("runRecipientUnknown")) ||
      title.includes(t("runRecovered")) ||
      title.includes("picked-") ||
      !attempt.textContent?.includes(
        t("contextEstimateBasis").replace("{bytes}", "400"),
      ) ||
      !completed?.textContent?.includes(t("turnComplete")) ||
      !recovered?.textContent?.includes(t("runRecovered")) ||
      host.scrollWidth > host.clientWidth + 1
    )
      throw new Error("unconfirmed_start_history");
  };
  try {
    await check("zh-CN");
    await check("en-US");
  } finally {
    root.unmount();
    host.remove();
  }
}
