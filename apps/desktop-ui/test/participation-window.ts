// Isolated form in the history smoke window. No live send or provider access.
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { defaultPolicy, participationModes, remoteRef } from "@corax/protocol";
import { initialConversationState } from "../src/app/conversation-state.js";
import { ConversationView } from "../src/components/ConversationView.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";

export async function verifyParticipation() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("participation_scope");
  const provider = {
    id: "11111111-1111-1111-1111-111111111111",
    name: "Fixture",
    baseUrl: "https://fixture.invalid",
    models: ["main"],
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let unexpected = 0;
  const none = () => {
    unexpected++;
  };
  // Check all six forms together. This suite checks DOM state, not frame timing.
  const cases = (["zh-CN", "en-US"] as const).flatMap((language) =>
    participationModes.map((participation) => ({
      language,
      t: (key: TranslationKey) => translate(language, key),
      policy: { ...defaultPolicy, participation },
    })),
  );
  const forms = () => [...host.querySelectorAll("form")];
  const candidate = (form: HTMLFormElement) =>
    form.querySelector<HTMLInputElement>('input[name="executor"]');
  const toggle = async () => {
    flushSync(() => {
      for (const form of forms()) candidate(form)!.click();
    });
  };
  async function render(draft: string, main = "codex", loaded = true) {
    const view = h(
      "div",
      null,
      cases.map(({ language, t, policy }) =>
        h(ConversationView, {
          key: language + policy.participation,
          conversation: { ...initialConversationState, sessionId: "draft" },
          language,
          t,
          draft,
          policy: loaded ? policy : undefined,
          main,
          providers: {
            providers: [provider],
            plan: "",
            exec: "candidate",
            pending: false,
          },
          searchQuery: "",
          searchOpen: false,
          runnerReady: true,
          replaying: false,
          busy: false,
          canStop: false,
          models: [],
          promptsOpen: false,
          promptDisabled: true,
          setDraft: none,
          sendTurn: async () => none(),
          stopTurn: async () => none(),
          respondToApproval: async () => none(),
          respondToUserInput: async () => ({
            version: 1 as const,
            kind: "result" as const,
            requestId: "test-user-input",
            ok: true,
          }),
          reviewPlan: async () => {
            none();
            return false;
          },
          setModelSelection: none,
          onWorkspace: none,
          onPrompts: none,
          onContext: none,
          onClearSearch: none,
          onSearchChange: none,
        }),
      ),
    );
    flushSync(() => root.render(view));
    if (forms().length !== cases.length || unexpected)
      throw new Error("participation_count");
  }
  function expect(key: TranslationKey, checked = false) {
    for (const [i, form] of forms().entries()) {
      const { t, policy } = cases[i];
      const hint = t(key).replace(
        "{role}",
        t(`policy_${policy.participation}`),
      );
      if (
        form.querySelector('.composer-routing [role="status"]')?.textContent !==
          hint ||
        form.textContent?.includes(t("executorAuto")) ||
        new FormData(form).get("executor") !== (checked ? "candidate" : null)
      )
        throw new Error("participation_form");
    }
  }
  try {
    await render("/corax orchestrate task");
    expect("participationDraft");
    await toggle();
    expect("delegateIndependent", true);
    await toggle();
    expect("participationDraft");
    await render("/corax parallel task");
    expect("participationDraft");
    await render("/corax delegate task");
    expect("delegateIndependent");
    await render("@codex task");
    expect("delegateCodex");
    if (forms().some(candidate)) throw new Error("participation_named");
    await render("@executor task");
    expect("chooseExecutor");
    if (forms().some((f) => f.checkValidity()))
      throw new Error("participation_required");
    await toggle();
    expect("delegateIndependent", true);
    if (forms().some((f) => !f.checkValidity()))
      throw new Error("participation_selected");
    await render("@executor task", remoteRef(provider.id, "main"));
    expect("chooseExecutor");
    await render("/corax parallel task", "codex", false);
    expect("policyPending");
    await render("分别检查 A，B");
    expect("participationDraft");
    for (const loaded of [true, false]) {
      for (const text of [
        "分别检查 A，B，这次自己做",
        "分别检查 A，B，本次自己做",
        "分别检查 A，本轮不委派",
        "parallelize A, don't delegate this time",
      ]) {
        await render(text, "codex", loaded);
        if (
          forms().some(
            (form) =>
              form.querySelector('.composer-routing, input[name="executor"]') ||
              !form.querySelector('.plan-trigger[aria-pressed="false"]') ||
              !form.querySelector('.send-button[type="submit"]:enabled'),
          )
        )
          throw new Error("participation_opt_out");
      }
    }
    await render("plain task");
    if (host.querySelector('.composer-routing, input[name="executor"]'))
      throw new Error("participation_exit");
  } finally {
    root.unmount();
    host.remove();
  }
}
