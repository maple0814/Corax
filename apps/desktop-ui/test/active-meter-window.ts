import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import {
  initialConversationState,
  conversationReducer,
} from "../src/app/conversation-reducer.js";
import { ConversationMetrics } from "../src/features/conversation/ConversationMetrics.js";
import { translate } from "../src/i18n/index.js";
import { remoteRef, type CoraxEvent } from "@corax/protocol";

// A deterministic stream in the debug WebView; no provider requests.
export async function verifyActiveMeter() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let state = {
    ...initialConversationState,
    sessionId: "meter-session",
    threadId: "logical",
  } as typeof initialConversationState;
  const emit = (
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    at: number,
    itemId?: string,
  ) => {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      live: true,
      event: {
        version: 1,
        sessionId: "meter-session",
        threadId: "logical",
        turnId: "active",
        eventId: `live-${seq}`,
        seq,
        type,
        payload,
        occurredAt: new Date(at).toISOString(),
        itemId,
      },
    });
    flushSync(() =>
      root.render(
        createElement(ConversationMetrics, {
          conversation: state,
          ready: true,
          language: "en-US",
          t: (key) => translate("en-US", key),
        }),
      ),
    );
  };
  const readings = () =>
    Array.from(
      host.querySelectorAll(".conversation-metric-value"),
      (el) => el.textContent,
    ).join("|");
  const until = async (expected: string) => {
    const start = performance.now();
    while (readings() !== expected) {
      if (performance.now() - start > 2400) throw Error("active_meter_reading");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };
  try {
    const now = Date.now();
    const model = "gateway/alias";
    emit(
      "turn.started",
      {
        source: "api",
        model,
        main: remoteRef("aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", model),
        status: "running",
      },
      now - 1100,
    );
    emit("message.delta", { delta: "start " }, now - 1000, "answer");
    emit("message.delta", { delta: "hello world" }, now, "answer");
    await until("≈2tok/s|—|—");
    const sample = (output: number) => ({
      model,
      usage: { input: 100, output, total: 100 + output, window: 400 },
    });
    const later = Date.now();
    emit(
      "message.delta",
      { delta: "start ", apiSample: sample(5) },
      later - 1000,
      "next",
    );
    emit(
      "message.delta",
      { delta: "hello world", apiSample: sample(90) },
      later,
      "next",
    );
    await until("≈2tok/s|190 tok|25%");
    emit("turn.completed", { status: "completed" }, Date.now());
    await until("—|—|—");
  } finally {
    root.unmount();
    host.remove();
  }
}
