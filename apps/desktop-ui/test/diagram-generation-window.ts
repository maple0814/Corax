import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { isImplementation, type Implementation } from "@corax/protocol";
import { initialConversationState } from "../src/app/conversation-state.js";
import { DeskContext, useSessionDesk } from "../src/features/desk/use-desk.js";
import {
  ImplementationPanel,
  type DiagramApi,
} from "../src/features/workbench/ImplementationPanel.js";
import { translate } from "../src/i18n/index.js";
import { verifyNativeBasis } from "./native-basis-window.js";
import { chooseDropdown } from "./dropdown-window.js";

// Local component only: order the three recorded F2 snapshots independently
// of the generation acknowledgement, without sending another command.
export async function verifyDiagramGeneration(
  a: unknown,
  b: unknown,
  c: unknown,
  wait: (key: string, predicate: () => unknown) => Promise<void>,
) {
  if (
    !import.meta.env.DEV ||
    import.meta.env.VITE_CORAX_WINDOW_TEST !== "1" ||
    !isImplementation(a) ||
    !isImplementation(b) ||
    !isImplementation(c) ||
    a.sessionId !== b.sessionId ||
    b.sessionId !== c.sessionId ||
    new Set([a.id, b.id, c.id]).size !== 3 ||
    a.actions.length < 2
  )
    throw Error("generation_fixture_scope");
  await verifyNativeBasis(a, b, wait);
  const { sessionId } = a;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let calls = 0;
  let release: ((id: string) => void) | undefined;
  const api: DiagramApi = async (cmd) => {
    calls++;
    if (
      cmd.type !== "diagram.generate" ||
      cmd.sessionId !== sessionId ||
      cmd.basis !== "latest" ||
      cmd.files.length ||
      release
    )
      throw Error("generation_command");
    const id = await new Promise<string>((resolve) => {
      release = resolve;
    });
    return { ok: true, sessionId: id };
  };
  const generate = () =>
    host.querySelector<HTMLButtonElement>(".implementation-panel > button");
  const version = () =>
    host.querySelector<HTMLButtonElement>(".implementation-panel > .ui-select");
  const node = () =>
    host.querySelectorAll<HTMLButtonElement>(".diagram-list button")[1];
  const pinned = () =>
    version()?.value === a.id &&
    node()?.getAttribute("aria-pressed") === "true";
  const failure = () =>
    host.querySelector(".implementation-panel > [role=alert]");
  async function start() {
    generate()!.click();
    await wait("generation_pending", () => release && generate()?.disabled);
  }
  async function settle(id = sessionId) {
    release!(id);
    release = undefined;
    await wait("generation_reply", () => generate()?.disabled === false);
    if (id === sessionId && failure())
      throw Error("generation_unexpected_failure");
  }
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      function Form({
        implementations,
      }: {
        implementations: Implementation[];
      }) {
        const conversation = {
          ...initialConversationState,
          sessionId,
          threadId: "root",
          implementations,
        };
        const desk = useSessionDesk("fixture", conversation);
        return h(
          DeskContext.Provider,
          { value: desk },
          h(ImplementationPanel, {
            conversation,
            language,
            t: (key) => translate(language, key),
            api,
            busy: false,
          }),
        );
      }
      const render = (implementations: Implementation[]) =>
        root.render(h(Form, { implementations }));
      const before = calls;
      render([a, b]);
      await wait("generation_initial", () => version()?.value === b.id);
      await start();
      chooseDropdown(version(), a.id);
      node().click();
      await wait("generation_node", pinned);
      render([a, b, c]);
      await wait(
        "generation_snapshot",
        () => version()?.dataset.optionCount === "3" && pinned(),
      );
      await settle();
      if (!pinned()) throw Error("generation_late_choice");

      await start();
      chooseDropdown(version(), b.id);
      if (version()?.value !== b.id) throw Error("generation_intermediate");
      chooseDropdown(version(), a.id);
      node().click();
      await wait("generation_reselected", pinned);
      await settle();
      if (!pinned()) throw Error("generation_round_trip");

      await start();
      await settle("another-group");
      if (
        !pinned() ||
        failure()?.textContent !== translate(language, "diagramFailure")
      )
        throw Error("generation_foreign_group");
      await start();
      await settle();
      if (version()?.value !== c.id) throw Error("generation_latest");

      render([a, b]);
      await wait("generation_before_event", () => version()?.value === b.id);
      await start();
      chooseDropdown(version(), a.id);
      node().click();
      await wait("generation_before_receipt", pinned);
      await settle();
      render([a, b, c]);
      await wait(
        "generation_after_event",
        () => version()?.dataset.optionCount === "3",
      );
      if (!pinned()) throw Error("generation_early_reply");
      render([a, b]);
      await wait(
        "generation_older",
        () => version()?.dataset.optionCount === "2" && pinned(),
      );
      await start();
      await settle();
      if (version()?.value !== b.id) throw Error("generation_no_event");
      render([a, b, c]);
      await wait("generation_follow", () => version()?.value === c.id);
      if (calls !== before + 6) throw Error("generation_calls");
    }
  } finally {
    release?.(sessionId);
    root.unmount();
    host.remove();
  }
}
