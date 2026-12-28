import { isCoraxEvent, type Usage } from "@corax/protocol";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { ActivityDrawer } from "../src/components/ActivityDrawer.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";

// Run in the debug WebView without a transport. The wire tests separately
// verify the transition from a live sequence gap through the final page.
export function verifyLiveReadings(seed: ConversationUiState) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const one = (selector: string) => host.querySelector<HTMLElement>(selector);
  const unexpected = (): never => {
    throw Error("reading_command");
  };
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      const t = (key: TranslationKey) => translate(language, key);
      let conversation = seed;
      const render = (replaying = false, connected = true, context = false) => {
        flushSync(() =>
          root.render(
            createElement(ActivityDrawer, {
              workspace: "/workspace",
              panel: context ? "context" : "agents",
              t,
              language,
              conversation,
              active: false,
              setPanel: unexpected,
              api: {
                connected,
                replaying,
                threshold: 80,
                intervene: unexpected,
              },
            }),
          ),
        );
        if (one(".instance-detail > small")?.textContent !== "thread legacy")
          throw Error(`reading_selection_${conversation.lastSequence}`);
      };
      function observe(usage?: Usage | "complete") {
        const seq = conversation.lastSequence + 1;
        const event = {
          version: 1,
          sessionId: "s",
          threadId: "thread",
          turnId: "legacy",
          seq,
          type: usage === "complete" ? "turn.completed" : "agent.observed",
          eventId: `reading-${seq}`,
          occurredAt: new Date(seq * 1000).toISOString(),
          payload:
            usage === "complete"
              ? { status: "completed" }
              : {
                  version: 1,
                  nativeThread: "thread",
                  nativeTurn: "legacy",
                  ...(usage ? { kind: "usage", usage } : { kind: "compacted" }),
                },
        };
        if (!isCoraxEvent(event)) throw Error("reading_fixture");
        conversation = conversationReducer(conversation, {
          type: "runner_event",
          event,
          live: true,
        });
        return event;
      }
      const check = (key: TranslationKey, values: string, percent?: number) => {
        const cells = [...host.querySelectorAll(".usage-inspector dd")]
          .map((el) => el.textContent)
          .join("/");
        const meter = host.querySelector<HTMLMeterElement>(
          ".usage-inspector meter",
        );
        const alert = (percent ?? -1) >= 80;
        if (
          one(".usage-inspector > p")?.textContent !== t(key) ||
          cells !== values ||
          meter?.value !== percent ||
          (percent === undefined &&
            !!one(".usage-inspector")?.textContent?.includes(
              t("estimatedLeft"),
            )) ||
          !!one(".context-alert-count") !== alert ||
          one(".usage-inspector")!.textContent!.includes(t("contextAlert")) !==
            alert ||
          (percent === undefined &&
            one(
              '.instance-entry[aria-pressed="true"] small',
            )?.textContent?.includes("%"))
        )
          throw Error("reading_" + key.toLowerCase());
      };
      render();
      check("contextEstimate", "");
      // Pin the running instance through completion instead of relying on
      // the default order of two finished rows.
      const current = one('.instance-entry[aria-pressed="true"]');
      if (!current) throw Error("reading_target");
      flushSync(() => current.click());
      const sources =
        host.querySelector<HTMLDetailsElement>(".context-sources")!;
      sources.open = true;
      for (const label of [
        t("estimatedTokens").replace("{count}", "100"),
        t("contextTruncated"),
        t("contextRecorded"),
      ])
        if (!sources.textContent?.includes(label))
          throw Error("reading_sources");
      const basis = t("contextEstimateBasis").replace("{bytes}", "399");
      const checkSource = () => {
        const source = one(".usage-inspector .context-sources")?.textContent;
        if (
          !source?.includes(basis) ||
          !source.includes(t("contextTruncated")) ||
          !source.includes(t("estimatedTokens").replace("{count}", "100"))
        )
          throw Error("reading_estimate_basis");
      };
      if (one(".usage-inspector time")) throw Error("reading_missing_time");
      render(true);
      check("contextStaleUnavailable", "");
      checkSource();
      if (one(".usage-inspector time")) throw Error("reading_gap_time");
      render();
      check("contextEstimate", "");
      observe({ input: 0, total: 0, window: 100 });
      render();
      check("contextNative", "0/100/0", 0);
      observe({ input: 85, total: 100, window: null });
      render();
      check("contextWindowMissing", "85/—/100");
      checkSource();
      observe({ input: 101, total: 102, window: 100 });
      render();
      check("contextWindowConflict", "101/100/102");
      const high = observe({ input: 85, total: 105, window: 100 });
      render();
      check("contextNative", "85/100/105", 85);
      // Only Corax sequence orders committed readings, not cumulative totals.
      const reset = observe({ input: 10, total: 90, window: 100 });
      conversation = conversationReducer(conversation, {
        type: "runner_event",
        event: high,
        live: true,
      });
      render();
      check("contextNative", "10/100/90", 10);
      checkSource();
      if (
        !one(".usage-inspector time")?.textContent?.includes(
          t("contextSampleTime"),
        )
      )
        throw Error("reading_time_source");
      const time = one(".usage-inspector time")?.getAttribute("datetime");
      for (const context of [false, true]) {
        render(true, true, context);
        check("contextStale", "10/100/90");
        if (
          !time ||
          one(".usage-inspector time")?.getAttribute("datetime") !== time ||
          one('.observation-sync[role="status"]')?.textContent !==
            t("observationSync")
        )
          throw Error("reading_gap");
      }
      observe();
      const compactTime = new Date(
        conversation.lastSequence * 1000,
      ).toISOString();
      conversation = conversationReducer(conversation, {
        type: "runner_event",
        event: reset,
        live: true,
      });
      render();
      check("contextCompacted", "");
      checkSource();
      const checkCompacted = (at: string) => {
        const timestamp = one(".usage-inspector time");
        if (
          timestamp?.getAttribute("datetime") !== at ||
          !timestamp.textContent?.includes(t("contextCompactTime"))
        )
          throw Error("reading_compact_time");
      };
      checkCompacted(compactTime);
      if (one(".observation-sync")) throw Error("reading_caught_up");
      render(false, false);
      check("contextCompactedNoSample", "");
      checkCompacted(compactTime);
      observe({ input: 30, total: 90, window: 100 });
      render();
      check("contextNative", "30/100/90", 30);
      observe({ input: 30, total: 140, window: 100 });
      render();
      check("contextNative", "30/100/140", 30);
      render(false, false);
      check("contextStale", "30/100/140");
      checkSource();
      render();
      check("contextNative", "30/100/140", 30);
      observe();
      const lastTime = new Date(conversation.lastSequence * 1000).toISOString();
      observe("complete");
      render(false, true, true);
      check("contextCompactedNoSample", "");
      checkCompacted(lastTime);
      checkSource();

      // Verify compaction and an interrupted session as one live sidebar and
      // context scenario. The interruption keeps the compaction timestamp but
      // must not restore the old window percentage or active alert.
      conversation = seed;
      render();
      observe({ input: 85, total: 105, window: 100 });
      render();
      check("contextNative", "85/100/105", 85);
      if (
        !one(
          '.instance-entry[aria-pressed="true"] small',
        )?.textContent?.includes(t("contextAlertLabel"))
      )
        throw Error("reading_active_alert_missing");
      const compacted = observe();
      render();
      check("contextCompacted", "");
      const seq = conversation.lastSequence + 1;
      const interrupted = {
        version: 1,
        sessionId: "s",
        threadId: "thread",
        seq,
        type: "session.status",
        eventId: `reading-${seq}`,
        occurredAt: new Date(seq * 1000).toISOString(),
        payload: { status: "interrupted", reason: "runner_restart" },
      };
      if (!isCoraxEvent(interrupted))
        throw Error("reading_interrupted_fixture");
      conversation = conversationReducer(conversation, {
        type: "runner_event",
        event: interrupted,
        live: true,
      });
      const interruptedInstance = conversation.instances?.find(
        (item) => item.thread === "thread" && item.turn === "legacy",
      );
      if (
        interruptedInstance?.state !== "unknown" ||
        !interruptedInstance.compacted ||
        interruptedInstance.usage !== undefined ||
        interruptedInstance.sampled !== compacted.occurredAt
      )
        throw Error("reading_interrupted_projection");
      for (const context of [false, true]) {
        render(false, true, context);
        check("contextCompactedNoSample", "");
        checkCompacted(compacted.occurredAt);
        checkSource();
        if (!context) {
          const row = one(
            '.instance-entry[aria-pressed="true"] small',
          )?.textContent;
          if (
            !row?.includes(t("instance_unknown")) ||
            row.includes("%") ||
            row.includes(t("contextAlertLabel"))
          )
            throw Error("reading_interrupted_sidebar");
        }
      }
      flushSync(() => root.render(null));
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
