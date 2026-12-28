import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import {
  isCoraxCommandResultEnvelope,
  isImplementation,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { ImplementationPanel } from "../src/features/workbench/ImplementationPanel.js";
import { translate } from "../src/i18n/index.js";

// Reuse the two F2 snapshots and a genuine successful response in an isolated
// component. The close events are synthetic; no command leaves the component.
export async function verifySourceClose(
  previous: unknown,
  current: unknown,
  receipt: unknown,
  wait: (key: string, predicate: () => unknown) => Promise<void>,
) {
  if (
    !import.meta.env.DEV ||
    import.meta.env.VITE_CORAX_WINDOW_TEST !== "1" ||
    !isImplementation(previous) ||
    !isImplementation(current) ||
    !isCoraxCommandResultEnvelope(receipt) ||
    !receipt.sourceDiff ||
    receipt.sourceDiff.id !== current.id ||
    receipt.sourceDiff.previous !== previous.id ||
    receipt.sessionId !== current.sessionId ||
    current.sessionId !== previous.sessionId
  )
    throw new Error("close_fixture_scope");
  const { sessionId } = current;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const state = {
    ...initialConversationState,
    sessionId,
    implementations: [previous, current],
    continuation: "live" as const,
  };
  let calls = 0;
  let release: (() => void) | undefined;
  const render = (conversation: typeof initialConversationState) =>
    root.render(
      h(ImplementationPanel, {
        conversation,
        language: "zh-CN",
        t: (key) => translate("zh-CN", key),
        busy: false,
        api: async (cmd) => {
          calls++;
          if (
            cmd.type !== "diagram.diff" ||
            cmd.node !== receipt.sourceDiff!.node ||
            cmd.id !== current.id ||
            cmd.sessionId !== sessionId ||
            cmd.previous !== previous.id
          )
            throw new Error("close_target");
          if (calls === 2)
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          return receipt;
        },
      }),
    );
  const button = () =>
    [...host.querySelectorAll("button")].find(
      (b) => b.textContent === translate("zh-CN", "diagramDiff") && !b.disabled,
    );
  const output = () => host.querySelector(".source-diff pre");
  const closed = conversationReducer(state, {
    type: "runner_event",
    live: true,
    event: {
      version: 1,
      type: "session.status",
      seq: 1,
      eventId: "close",
      occurredAt: current.createdAt,
      sessionId,
      payload: { status: "closed" },
    },
  });
  try {
    const node = () =>
      host.querySelectorAll<HTMLButtonElement>(".diagram-list button")[
        receipt.sourceDiff!.node
      ];
    render(state);
    await wait("close_node", node);
    node().click();
    await wait(
      "close_target",
      () => node().getAttribute("aria-pressed") === "true" && button(),
    );
    button()!.click();
    await wait("close_visible", output);
    render(closed);
    await wait("close_purged", () => !output() && button());
    const closedButton = button()!;
    render(state);
    await wait(
      "close_live_again",
      () =>
        !closedButton.isConnected &&
        button() &&
        !host.querySelector(".source-diff"),
    );
    button()!.click();
    await wait("close_held", () => release && !button());
    const old = node();
    const priorButton = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === translate("zh-CN", "diagramDiff"),
    )!;
    render(closed);
    await wait(
      "close_released_view",
      () => !priorButton.isConnected && old.isConnected,
    );
    release!();
    await wait("close_settled", button);
    if (calls !== 2 || output() || host.querySelector("pre[role=status]"))
      throw new Error("late_source_after_close");
  } finally {
    release?.();
    root.unmount();
    host.remove();
  }
}
