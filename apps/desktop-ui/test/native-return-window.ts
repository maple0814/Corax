import type { useRunnerConversation } from "../src/app/use-conversation.js";
import { translate, type Language } from "../src/i18n/index.js";
import type { FollowClient } from "./follow-model-window.js";

export async function verifyNativeReturn({
  runner,
  wait,
  host,
  pick,
  api,
  language,
  original,
  sessionId,
  digest,
}: {
  runner: FollowClient;
  wait: (key: string, predicate: () => unknown) => Promise<void>;
  host: HTMLElement;
  pick: (id: string) => Promise<void>;
  api: () => ReturnType<typeof useRunnerConversation>;
  language: Language;
  original: string;
  sessionId: string;
  digest: string;
}) {
  const one = (selector: string) =>
    host.querySelector<HTMLButtonElement>(selector);
  const draft = "keep this message";
  const dialog = () => document.querySelector("dialog.workbench-dialog[open]");
  const action = (key: "handoffCancel" | "handoffSend") =>
    [...dialog()!.querySelectorAll("button")]
      .find((b) => b.textContent === translate(language, key))!
      .click();
  const native = `Codex [second] · Twin · ${translate(language, "reasoningEffort")}: low`;
  const count = (previews: number, sends: number) => {
    if (
      runner.previews.length !== previews ||
      runner.sends.length !== sends ||
      runner.unexpected.length
    )
      throw Error("native_return_commands");
  };
  const preview = async () => {
    one(".send-button:enabled")!.click();
    await wait(
      "native_preview",
      () => api().mainAgent.review && dialog()?.querySelector("strong"),
    );
    const title = `${translate(language, "handoffTitle")} · ${native}`;
    if (
      dialog()!.querySelector("strong")?.textContent !== title ||
      dialog()!.getAttribute("aria-label") !== title
    )
      throw Error("native_return_identity");
  };
  async function restore(previews: number, sends: number) {
    await wait(
      "native_return",
      () => !dialog() && one(".handoff-return button:enabled"),
    );
    const button = one(".handoff-return button")!;
    if (
      api().mainAgent.selected !== original ||
      api().modelSelection ||
      api().draft !== draft ||
      !button.textContent?.includes(native) ||
      !one(".handoff-return [role=status]")?.textContent?.includes(
        "API · Team A · same",
      )
    )
      throw Error("native_return_recipient");
    button.click();
    await wait(
      "native_reselect",
      () => !one(".handoff-return") && api().mainAgent.selected === "codex",
    );
    if (
      api().modelSelection?.id !== "second" ||
      api().modelSelection?.effort !== "low" ||
      api().draft !== draft ||
      api().mainAgent.review
    )
      throw Error("native_return_selection");
    count(previews, sends);
  }
  api().setDraft(draft);
  await wait("native_draft", () => api().draft === draft);
  await pick("second");
  one(".model-picker-button")!.click();
  await wait("native_effort", () => one(".model-effort-options button"));
  one(".model-effort-options button")!.click();
  await wait("native_low", () => api().modelSelection?.effort === "low");
  await preview();
  action("handoffCancel");
  await restore(1, 0);
  runner.reject = "preview";
  one(".send-button:enabled")!.click();
  await restore(2, 0);
  runner.reject = "start";
  await preview();
  action("handoffSend");
  await restore(3, 1);
  runner.reject = undefined;
  await preview();
  action("handoffSend");
  await wait(
    "native_accepted",
    () => runner.sends.length === 2 && !api().modelSelection,
  );
  runner.status = "running";
  runner.emit("turn.started");
  await wait(
    "native_running",
    () => api().conversation.turnStatus === "running",
  );
  runner.status = "failed";
  runner.emit("turn.failed");
  await restore(4, 2);
  if (
    runner.previews.some(
      (c) =>
        c.type !== "agent.handoff" ||
        c.sessionId !== sessionId ||
        c.target !== "codex" ||
        c.historySource !== "corax",
    ) ||
    runner.sends.some(
      (c) =>
        c.main !== "codex" ||
        c.text !== draft ||
        c.sessionId !== sessionId ||
        c.historySource !== "corax" ||
        c.handoff !== digest ||
        c.selection?.id !== "second" ||
        c.selection.effort !== "low",
    )
  )
    throw Error("native_return_dispatch");

  await preview();
  if (
    dialog()!.querySelector("pre") ||
    !dialog()!.textContent?.includes(translate(language, "handoffNoExcerpt"))
  )
    throw Error("native_empty_excerpt");
  count(5, 2);
  action("handoffCancel");
  await restore(5, 2);

  await pick(original);
  if (one(".native-plan-trigger") || one(".plan-trigger"))
    throw Error("text_plan_shortcut_retained");
  api().setDraft("/plan preserve");
  await wait(
    "native_plan_text",
    () =>
      one(".composer-routing")?.textContent?.includes(
        translate(language, "commandUnsupported"),
      ) && one(".send-button:disabled"),
  );
  if (api().mainAgent.selected !== original) throw Error("text_plan_model");
  api().setDraft("/");
  const palette = () => host.querySelector<HTMLElement>(".corax-commands");
  await wait(
    "text_commands",
    () => !!palette()?.querySelector(".command-groups"),
  );
  const codes = [...palette()!.querySelectorAll("button code")].map(
    (item) => item.textContent,
  );
  if (
    codes[0] !== "/goal" ||
    codes[1] !== "/compact" ||
    !palette()!.textContent?.includes(translate(language, "agentCommandsGroup"))
  )
    throw Error("text_command_layers");
  palette()!
    .querySelector<HTMLButtonElement>('[data-testid="command-palette-close"]')!
    .click();
  api().setDraft(draft);
  count(5, 2);
}
