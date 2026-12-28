import { createElement, Fragment, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ContextInspector } from "../src/features/workbench/ContextInspector.js";
import { AgentMonitor } from "../src/features/workbench/AgentMonitor.js";
import { Trajectory } from "../src/features/desk/Trajectory.js";
import { sameNameFixture } from "./instance-label-fixture.js";
import {
  translate,
  type Language,
  type TranslationKey,
} from "../src/i18n/index.js";
import {
  apiResponseFixture,
  apiResponses,
  connectionHistory,
  connectionIds,
} from "./api-response-fixture.js";

export function verifyApiReceipts(language: Language) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("fixture_scope");
  const host = document.createElement("div");
  host.style.width = "244px";
  document.body.append(host);
  const root = createRoot(host);
  const t = (key: TranslationKey) => translate(language, key);
  try {
    for (const responses of [
      apiResponses,
      [{ model: null, usage: null }],
      [],
    ]) {
      const item = apiResponseFixture(responses).state.instances![0]!;
      flushSync(() =>
        root.render(
          createElement(ContextInspector, {
            item,
            t,
            language,
            connected: true,
            threshold: 80,
          }),
        ),
      );
      const panel = host.querySelector(".api-response-receipts");
      if (
        !panel ||
        host.querySelector(".instance-connection code")?.textContent !==
          connectionIds[0] ||
        !panel.textContent?.includes(t("apiUsageLimits")) ||
        !panel.textContent.includes("requested-alias") ||
        !host.textContent?.includes(t("contextEstimate"))
      )
        throw new Error("api_receipt_source");
      if (responses === apiResponses) {
        const rows = panel.querySelectorAll("li");
        if (rows.length !== 2) throw new Error("api_receipt_count");
        for (const [index, response] of apiResponses.entries()) {
          const expected = [
            response.model,
            ...[
              response.usage!.input,
              response.usage!.output,
              response.usage!.total,
            ].map((count) => count.toLocaleString(language)),
          ];
          const actual = Array.from(
            rows[index]!.querySelectorAll("dd"),
            (node) => node.textContent,
          );
          if (JSON.stringify(actual) !== JSON.stringify(expected))
            throw new Error("api_receipt_values_" + index);
        }
      } else if (
        !panel.textContent.includes(
          t(responses.length ? "apiNotReported" : "apiReceiptUnavailable"),
        )
      )
        throw new Error("api_receipt_unknown");
      if (
        host.querySelector("meter") ||
        panel.textContent.includes(t("inputTotal")) ||
        host.scrollWidth > host.clientWidth + 1
      )
        throw new Error("api_receipt_window");
    }
    const first = {
      model: "requested-alias",
      usage: { input: 4, output: 1, total: 5 },
    };
    for (const phase of ["waiting", "interrupted", "complete"]) {
      const f = apiResponseFixture([], first);
      if (phase === "interrupted")
        f.emit("turn.interrupted", { status: "interrupted" }, "api-turn");
      if (phase === "complete")
        f.emit(
          "agent.observed",
          {
            version: 1,
            kind: "api",
            responses: [first, { model: first.model, usage: null }],
          },
          "api-turn",
        );
      const item = f.current().instances![0];
      flushSync(() =>
        root.render(
          createElement(ContextInspector, {
            item,
            t,
            language,
            connected: true,
            threshold: 80,
          }),
        ),
      );
      const panel = host.querySelector(".api-response-receipts");
      const partial = phase !== "complete";
      if (
        !panel ||
        panel.querySelectorAll("li").length !== (partial ? 1 : 2) ||
        panel.textContent?.includes(t("apiFirstResponseOnly")) !== partial ||
        panel.textContent?.includes(t("apiNotReported")) === partial ||
        panel.querySelector("time")?.getAttribute("datetime") !==
          f.events[2].occurredAt ||
        panel.querySelector("li dd:last-child")?.textContent !== "5" ||
        host.querySelector("meter") ||
        host.scrollWidth > host.clientWidth + 1
      )
        throw Error("handoff_receipt_" + phase);
    }
    const c = connectionHistory().current();
    function Probe({ conversation = c }: { conversation?: typeof c }) {
      const [selected, select] = useState<string>();
      return createElement(
        Fragment,
        null,
        createElement(AgentMonitor, {
          t,
          language,
          conversation,
          selected,
          select,
          reveal: true,
          contextOnly: false,
          api: {
            connected: true,
            threshold: 80,
            intervene: () => {
              throw Error("connection_command");
            },
          },
        }),
        createElement(Trajectory, {
          t,
          language,
          c: conversation,
          connected: true,
          threshold: 80,
        }),
      );
    }
    flushSync(() => root.render(createElement(Probe)));
    const entries = () => [
      ...host.querySelectorAll<HTMLButtonElement>(".instance-entry"),
    ];
    const trail = () => [
      ...host.querySelectorAll(".desk-trail [data-reading]"),
    ];
    if (
      trail().length !== 3 ||
      !entries().some((x) => x.textContent?.includes("Codex · requested-alias"))
    )
      throw Error("connection_turns");
    const search = host.querySelector<HTMLInputElement>(".desk-trail input")!;
    for (const [i, id] of connectionIds.entries()) {
      const entry = entries().find((x) => x.textContent?.includes(id));
      const status = t(i ? "instance_running" : "instance_failed");
      if (!entry || !entry.textContent?.includes(status))
        throw Error("connection_state");
      flushSync(() => entry.click());
      const detail = host.querySelector(".instance-detail");
      if (
        detail?.querySelector(".instance-connection code")?.textContent !==
          id ||
        !detail.getAttribute("aria-label")?.includes(id) ||
        !detail.textContent?.includes(t("apiReceiptUnavailable")) ||
        detail.querySelector("meter")
      )
        throw Error("connection_detail");
      flushSync(() => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(search, id);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const [match] = trail();
      if (
        trail().length !== 1 ||
        !match.textContent?.includes(id) ||
        !match.textContent.includes(status) ||
        match.getAttribute("data-reading") !==
          (i ? "main:later" : "main:api-turn")
      )
        throw Error("connection_search");
    }
    if (host.scrollWidth > host.clientWidth + 1)
      throw Error("connection_overflow");
    const conversation = sameNameFixture([
      { id: connectionIds[0], receipt: apiResponses[0] },
      { id: connectionIds[1], receipt: apiResponses[1] },
    ]);
    flushSync(() =>
      root.render(createElement(Probe, { conversation, key: "runs" })),
    );
    for (const i of [0, 1, 0]) {
      const id = connectionIds[i];
      const matches = entries().filter((x) =>
        x.textContent?.includes(`API [${id}] · same`),
      );
      if (matches.length !== 1) throw Error("api_run_identity");
      flushSync(() => matches[0].click());
      const detail = host.querySelector(".instance-detail");
      const usage = apiResponses[i].usage!;
      const expected = [
        apiResponses[i].model,
        ...[usage.input, usage.output, usage.total].map((n) =>
          n.toLocaleString(language),
        ),
      ];
      const cells = Array.from(
        host.querySelectorAll(".instance-detail .api-response-receipts dd"),
        (node) => node.textContent,
      );
      if (
        !detail?.textContent?.includes(`call${i + 1}-12345678`) ||
        detail.querySelector(".instance-connection code")?.textContent !== id ||
        JSON.stringify(cells) !== JSON.stringify(expected) ||
        detail.querySelector("meter, .attempt-actions") ||
        host.scrollWidth > host.clientWidth + 1
      )
        throw Error("api_run_receipt_" + i);
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
