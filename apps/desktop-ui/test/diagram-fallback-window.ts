import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { isImplementation, type Implementation } from "@corax/protocol";
import { initialConversationState } from "../src/app/conversation-state.js";
import {
  ImplementationPanel,
  type DiagramApi,
} from "../src/features/workbench/ImplementationPanel.js";
import { translate, type Language } from "../src/i18n/index.js";

// Component-only faults, never delivered to the window's Runner connection.
export async function verifyDiagramFallback(
  snapshot: unknown,
  wait: (key: string, predicate: () => unknown) => Promise<void>,
) {
  if (
    !import.meta.env.DEV ||
    import.meta.env.VITE_CORAX_WINDOW_TEST !== "1" ||
    !isImplementation(snapshot)
  )
    throw Error("fallback_scope");
  const { sessionId, id, actions } = snapshot;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let unknownRoot: ReturnType<typeof createRoot> | undefined;
  let unknownHost: HTMLDivElement | undefined;
  let svgCalls = 0;
  let mermaidCalls = 0;
  const api: DiagramApi = async (command) => {
    if (
      command.type !== "diagram.export" ||
      command.sessionId !== sessionId ||
      command.id !== id
    )
      throw Error("unexpected_export");
    if (command.format === "svg") {
      svgCalls++;
      if (svgCalls === 3 && command.view === "flow")
        return {
          ok: true,
          sessionId,
          reportName: "report-00000000-0000-0000-0000-000000000000.svg",
        };
      return {
        ok: false,
        sessionId,
        error: { code: "report_failed", message: "PRIVATE_DIAGNOSTIC" },
      };
    }
    mermaidCalls++;
    if (mermaidCalls === 1)
      return {
        ok: true,
        sessionId,
        reportName: "report-00000000-0000-0000-0000-000000000000.mmd",
      };
    if (mermaidCalls === 2)
      return {
        ok: false,
        sessionId,
        error: { code: "report_failed", message: "PRIVATE_DIAGNOSTIC" },
      };
    throw Error("lost_reply");
  };
  const render = (
    language: Language,
    implementations: Implementation[] = [snapshot],
  ) =>
    root.render(
      h(ImplementationPanel, {
        t: (key) => translate(language, key),
        language,
        api,
        busy: false,
        conversation: {
          ...initialConversationState,
          sessionId,
          implementations,
        },
      }),
    );
  const button = (text: string) =>
    Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === text && !b.disabled,
    );
  const text = () =>
    Array.from(
      host.querySelectorAll<HTMLPreElement>(
        ".diagram-receipt pre[role=region]",
      ),
    );
  const verify = (language: Language) => {
    const [seq, flow] = text();
    if (
      !seq?.textContent?.includes("P0 ->> P1") ||
      !flow?.textContent?.includes(
        `${translate(language, "diagram_yes")} → #`,
      ) ||
      !flow.textContent.includes(
        `${translate(language, "diagram_error")} → #`,
      ) ||
      !text().every(
        (el) =>
          el
            .getAttribute("aria-label")
            ?.includes(translate(language, "diagramTextFallback")) &&
          el.tabIndex === 0 &&
          el.textContent?.includes(`#${actions.length} · `) &&
          !/callback\.js|ledger|PRIVATE_DIAGNOSTIC/.test(el.textContent),
      ) ||
      host.querySelectorAll(".diagram-receipt [role=alert]").length !== 2 ||
      host.querySelector(".diagram-receipt [role=status]")
    )
      throw Error("fallback_content");
  };
  try {
    render("zh-CN");
    await wait("fallback_start", () => button("脱敏导出 · SVG"));
    button("脱敏导出 · SVG")!.click();
    await wait("fallback_sequence", () => text().length === 1);
    button("业务流程图")!.click();
    await wait(
      "fallback_view",
      () => button("业务流程图")?.getAttribute("aria-pressed") === "true",
    );
    button("脱敏导出 · SVG")!.click();
    await wait("fallback_flow", () => text().length === 2);
    verify("zh-CN");
    render("en-US");
    await wait("fallback_language", () => button("Redacted export · SVG"));
    verify("en-US");
    const last = host.querySelectorAll<HTMLButtonElement>(
      ".diagram-list button",
    )[actions.length - 1];
    last.click();
    await wait(
      "fallback_navigation",
      () =>
        last.getAttribute("aria-pressed") === "true" &&
        button("Show source line"),
    );
    button("Redacted export · SVG")!.click();
    await wait(
      "fallback_retry",
      () =>
        text().length === 1 &&
        host.querySelector(".diagram-receipt [role=status]"),
    );
    if (
      svgCalls !== 3 ||
      !text()[0].textContent?.includes("P0 ->> P1") ||
      !host
        .querySelector(".diagram-receipt [role=status]")
        ?.textContent?.includes("Business flow · SVG")
    )
      throw Error("fallback_replaced_other_view");
    const receipt: Implementation = {
      ...snapshot,
      id: "receipt-only",
      basis: "another-turn",
      files: [],
      actions: [],
      gaps: ["source_empty"],
    };
    const next = { ...snapshot, id: "manual-again", basis: receipt.basis };
    if (!isImplementation(receipt) || !isImplementation(next))
      throw Error("invalid_baseline");
    for (const language of ["zh-CN", "en-US"] as const) {
      for (const after of [false, true]) {
        render(
          language,
          after ? [snapshot, receipt, next] : [snapshot, receipt],
        );
        const key = after ? next.id : receipt.id;
        const panel = () =>
          host.querySelector<HTMLDetailsElement>(
            `details[data-reading="compare:${key}"]`,
          );
        await wait(
          "comparison_ready",
          () =>
            panel()?.querySelector("summary")?.textContent ===
            translate(language, "diagramCompare"),
        );
        panel()!.querySelector("summary")!.click();
        await wait("comparison_open", () => panel()?.open);
        const diff = panel()!.querySelector("pre")!.textContent!;
        const note = translate(
          language,
          after ? "diagramCurrentOnly" : "diagramPreviousOnly",
        );
        if (
          !diff.includes(`${snapshot.files[0].path} · ${note}`) ||
          /[−+]|ledger/.test(diff) ||
          svgCalls !== 3 ||
          button(translate(language, "diagramDiff"))
        )
          throw Error("comparison_unverified_delta");
      }
    }

    const exportButton = (text: string) =>
      Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent === text && !b.disabled,
      );
    render("en-US");
    await wait("mermaid_original_report", () =>
      exportButton("Redacted export · Mermaid"),
    );
    button("Business flow")!.click();
    await wait(
      "mermaid_flow_view",
      () => button("Business flow")?.getAttribute("aria-pressed") === "true",
    );
    exportButton("Redacted export · Mermaid")!.click();
    await wait("mermaid_first_receipt", () =>
      Array.from(
        host.querySelectorAll(
          ".diagram-receipt [role=status], .diagram-receipt [role=alert]",
        ),
      ).some((item) => item.textContent?.includes("Mermaid")),
    );
    const mermaidSaved = Array.from(
      host.querySelectorAll(".diagram-receipt [role=status]"),
    ).find((item) => item.textContent?.includes("Mermaid"));
    if (
      !mermaidSaved?.textContent?.includes(
        "report-00000000-0000-0000-0000-000000000000.mmd",
      )
    )
      throw Error("mermaid_saved_receipt_mismatch");
    if (!mermaidSaved.textContent?.includes("Business flow · Mermaid"))
      throw Error("mermaid_saved_view_mismatch");
    button("UML sequence")!.click();
    await wait(
      "mermaid_sequence_view",
      () => button("UML sequence")?.getAttribute("aria-pressed") === "true",
    );
    exportButton("Redacted export · Mermaid")!.click();
    await wait("mermaid_failed", () =>
      Array.from(host.querySelectorAll(".diagram-receipt [role=alert]")).some(
        (item) =>
          item.textContent?.includes("UML sequence · Mermaid") &&
          item.textContent.includes("Export failed"),
      ),
    );
    if (
      !text()[0]?.textContent?.includes("P0 ->> P1") ||
      text()[0].textContent?.includes("PRIVATE_DIAGNOSTIC")
    )
      throw Error("mermaid_failed_fallback");
    exportButton("Redacted export · Mermaid")!.click();
    await wait("mermaid_unknown", () =>
      Array.from(host.querySelectorAll(".diagram-receipt [role=status]")).some(
        (item) =>
          item.textContent?.includes("UML sequence · Mermaid") &&
          item.textContent.includes("Export result unconfirmed"),
      ),
    );
    const mermaidUnknown = Array.from(
      host.querySelectorAll(".diagram-receipt [role=status]"),
    ).find(
      (item) =>
        item.textContent?.includes("UML sequence · Mermaid") &&
        item.textContent.includes("Export result unconfirmed"),
    );
    const mermaidUnknownReceipt = mermaidUnknown?.closest(".diagram-receipt");
    if (
      mermaidCalls !== 3 ||
      !mermaidUnknownReceipt ||
      mermaidUnknownReceipt.querySelector("[role=alert], pre[role=region]")
    )
      throw Error("mermaid_unknown_export_alert");

    // A lost reply is explicitly unknown: it must not become a failed alert.
    unknownHost = document.createElement("div");
    document.body.append(unknownHost);
    unknownRoot = createRoot(unknownHost);
    unknownRoot.render(
      h(ImplementationPanel, {
        t: (key) => translate("zh-CN", key),
        language: "zh-CN",
        api: async () => {
          throw Error("lost_reply");
        },
        busy: false,
        conversation: {
          ...initialConversationState,
          sessionId,
          implementations: [snapshot],
        },
      }),
    );
    const unknownButton = () =>
      Array.from(unknownHost!.querySelectorAll("button")).find(
        (b) => b.textContent === "脱敏导出 · SVG" && !b.disabled,
      );
    await wait("unknown_start", () => unknownButton());
    unknownButton()!.click();
    await wait(
      "unknown_receipt",
      () =>
        unknownHost!
          .querySelector(".diagram-receipt [role=status]")
          ?.textContent?.includes(translate("zh-CN", "diagramExportUnknown")) ??
        false,
    );
    if (
      unknownHost.querySelector(".diagram-receipt [role=alert]") ||
      unknownHost
        .querySelector(".diagram-receipt [role=status]")
        ?.textContent?.includes(translate("zh-CN", "diagramExportFailed"))
    )
      throw Error("unknown_export_alert");
  } finally {
    root.unmount();
    host.remove();
    unknownRoot?.unmount();
    unknownHost?.remove();
  }
}
