import { createElement } from "react";
import { defaultPolicy, type CoraxCommand } from "@corax/protocol";
import type { useRunnerConversation } from "../src/app/use-conversation.js";
import { ConversationView } from "../src/components/ConversationView.js";
import { translate } from "../src/i18n/index.js";

type Api = ReturnType<typeof useRunnerConversation>;
type Client = {
  sends: Extract<CoraxCommand, { type: "turn.send" }>[];
  previews: number;
  delayPreview: boolean;
  release?: () => void;
};
const unexpected = () => {
  throw new Error("handoff_option_side_effect");
};
export function handoffForm(api: Api, language: "zh-CN" | "en-US" = "zh-CN") {
  return createElement(ConversationView, {
    ...api,
    main: api.mainAgent.selected,
    providers: api.providerBusy ? undefined : api.providers,
    language,
    t: (key) => translate(language, key),
    onCommandPanel: unexpected,
    workspace: undefined,
    runnerReady: true,
    busy: api.isBusy,
    searchQuery: "",
    searchOpen: false,
    promptsOpen: false,
    promptDisabled: true,
    onWorkspace: unexpected,
    onPrompts: unexpected,
    onContext: unexpected,
    onClearSearch: unexpected,
    onSearchChange: unexpected,
  });
}

// Continue in the group whose last acknowledged turn was sent to the text agent.
export async function verifyHandoffOptions({
  wait,
  host,
  runner,
  api,
  remote,
}: {
  wait: (key: string, predicate: () => unknown) => Promise<void>;
  host: HTMLElement;
  runner: Client;
  api: () => Api;
  remote: string;
}) {
  const draft = "/corax orchestrate check options";
  const before = runner.sends.length;
  const previews = runner.previews;
  const one = (selector: string) =>
    host.querySelector<HTMLButtonElement>(selector);
  const box = () =>
    host.querySelector<HTMLInputElement>('input[name="executor"]');
  const review = () => api().mainAgent.review;
  const heldPreview = () => runner.release;
  if (api().conversation.main !== remote) throw new Error("options_origin");
  api().mainAgent.choose("codex");
  api().setDraft(draft);
  await wait(
    "options_form",
    () => box() && one(".model-picker-button:enabled"),
  );
  const model = async (selector: string, id?: string, effort?: string) => {
    one(".model-picker-button")!.click();
    await wait("options_menu", () => one(selector));
    one(selector)!.click();
    await wait(
      "options_chosen",
      () =>
        !one(".model-picker-menu") &&
        api().modelSelection?.id === id &&
        api().modelSelection?.effort === effort,
    );
  };
  const select = () =>
    model('.model-picker-option[title="chosen"]', "chosen", "high");
  const toggle = async (checked: boolean) => {
    box()!.click();
    await wait("options_executor", () => box()?.checked === checked);
  };
  await select();
  async function change(
    name: string,
    edit: () => Promise<unknown>,
    visible = false,
  ) {
    runner.release = undefined;
    runner.delayPreview = !visible;
    let settled = false;
    const executor = new FormData(host.querySelector("form")!).get("executor");
    const send = api()
      .sendTurn(
        draft,
        undefined,
        typeof executor === "string" ? executor : undefined,
      )
      .finally(() => {
        settled = true;
      });
    await wait("options_loading", () => (visible ? review() : runner.release));
    const old = review();
    await edit();
    heldPreview()?.();
    old?.resolve(true);
    await wait("options_decision", () => settled || review());
    review()?.resolve(true);
    await wait("options_settled_" + name, () => settled);
    await send;
    if (runner.sends.length !== before) throw new Error("options_sent_" + name);
    if (
      api().draft !== draft ||
      api().mainAgent.selected !== (name === "clear" ? remote : "codex") ||
      api().mainAgent.returned ||
      review()
    )
      throw new Error("options_reset_" + name);
  }
  await change("effort", () =>
    model(".model-effort-options button:first-of-type", "chosen", "low"),
  );
  await change("model", () =>
    model('.model-picker-option[title="other"]', "other", "low"),
  );
  await change("clear", () => model(".model-picker-option:not([title])"));
  await select();
  await change("toggle", () => toggle(true));
  await change("restore", async () => {
    await toggle(false);
    await toggle(true);
  });
  await change(
    "policy",
    async () => {
      await api().savePolicy({ ...defaultPolicy, participation: "coordinate" });
      await wait(
        "options_policy",
        () => api().policy?.participation === "coordinate",
      );
    },
    true,
  );
  await change("default", async () => {
    if (
      !(await api().manageProvider({
        type: "provider.manage",
        action: "main",
        main: remote,
      }))
    )
      throw new Error("options_default_save");
    await wait("options_default", () => api().providers?.main === remote);
  });
  await change("provider", async () => {
    await api().manageProvider({
      type: "provider.manage",
      action: "roles",
      exec: "other",
      plan: "",
    });
    await wait(
      "options_provider",
      () => box()?.value === "other" && !box()?.checked,
    );
  });
  await select();
  await toggle(true);
  // Change the model while the first preview is still in the client. A second
  // click without a change must not bypass the single pending decision.
  runner.release = undefined;
  runner.delayPreview = true;
  await model('.model-picker-option[title="other"]', "other", "low");
  one(".send-button:enabled")!.click();
  await wait("options_held", heldPreview);
  const late = heldPreview()!;
  one(".send-button:enabled")!.click();
  if (runner.previews !== previews + 9 || heldPreview() !== late)
    throw new Error("options_repeat");
  await select();
  runner.delayPreview = false;
  one(".send-button:enabled")!.click();
  await wait("options_final", review);
  const fresh = review()!;
  late();
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (
    review() !== fresh ||
    runner.sends.length !== before ||
    api().draft !== draft
  )
    throw new Error("options_late");
  one(".model-picker-button")!.click();
  await wait("options_peek", () => one(".model-picker-menu"));
  if (review() !== fresh) throw new Error("options_peek_changed");
  fresh.resolve(true);
  await wait(
    "options_sent",
    () =>
      runner.sends.length > before && !api().isBusy && api().draft === draft,
  );
  const sent = runner.sends.at(-1)!;
  if (
    runner.previews !== previews + 10 ||
    runner.sends.length !== before + 1 ||
    sent.main !== "codex" ||
    sent.text !== draft ||
    sent.sessionId !== api().conversation.sessionId ||
    sent.handoff !== "b".repeat(64) ||
    sent.executor !== "other" ||
    sent.selection?.id !== "chosen" ||
    sent.selection.effort !== "high"
  )
    throw new Error("options_final_command");
}
