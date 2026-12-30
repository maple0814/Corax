import { createElement } from "react";
import { ProviderPanel } from "../src/features/providers/ProviderPanel.js";
import type { useRunnerConversation } from "../src/app/use-conversation.js";
import { translate } from "../src/i18n/index.js";

export function connectionPanels(
  value: ReturnType<typeof useRunnerConversation>,
) {
  return (["providers", "roles"] as const).map((section) =>
    createElement(ProviderPanel, {
      ...value,
      key: section,
      section,
      t: (key) => translate("zh-CN", key),
    }),
  );
}

function checkSettings(
  host: HTMLElement,
  first: string,
  second: string,
  refs: string[],
) {
  const names = [
    ...host.querySelectorAll<HTMLElement>("#providers article summary strong"),
  ];
  const selected = (role: string) =>
    host.querySelector<HTMLElement>(`#model-${role}`)?.innerText;
  const identifiers = [
    ...host.querySelectorAll("#providers article details p code"),
  ];
  if (
    names.length !== 2 ||
    identifiers.length !== 2 ||
    identifiers.some((code, i) => code.textContent !== refs[i].split(":")[1]) ||
    first !== `API · ${names[0].innerText} · same` ||
    second !== `API · ${names[1].innerText} · same` ||
    !selected("main")?.startsWith(second) ||
    selected("plan") !== first ||
    selected("exec") !== second
  )
    throw Error("follow_settings_recipient");
}

export function modelPicker(
  host: HTMLElement,
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  names: string[],
  a: string,
  b: string,
) {
  const one = (selector: string) =>
    host.querySelector<HTMLButtonElement>(selector);
  let original = "";
  const pick = async (id?: string) => {
    one(".model-picker-button:enabled")!.click();
    const selector = id
      ? `.model-picker-option[title="${id}"]`
      : ".model-picker-option:not([title])";
    await wait("follow_menu", () => one(selector));
    if (!id && one(selector)?.textContent !== "使用当前对话模型")
      throw new Error("follow_conversation_label");
    const label = (ref: string) =>
      one(`.model-picker-option[title="${ref}"] span`)!.innerText;
    original = label(a);
    if (
      original === label(b) ||
      !original.includes(names[0]) ||
      (names[0] === "Codex" && original !== "API · Codex · same") ||
      one('.model-picker-option[title="compact-fixture"]')?.textContent !==
        "Codex · same"
    )
      throw new Error("follow_ambiguous_menu");
    if (id === b) {
      checkSettings(host, original, label(b), [a, b]);
      if (names[0] === "Team A") {
        const search = host.querySelector<HTMLInputElement>(
          ".model-picker-search",
        )!;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(search, "Team A");
        search.dispatchEvent(new Event("input", { bubbles: true }));
        await wait(
          "connection_filter",
          () => !one('.model-picker-option[title="compact-fixture"]'),
        );
        if (!one(selector) || !one(`.model-picker-option[title="${a}"]`))
          throw Error("follow_search_recipient");
      }
    }
    const chosen = id ? label(id) : original;
    one(selector)!.click();
    await wait(
      "follow_close",
      () => !one(".model-picker-menu") && !!one(".model-picker-button"),
    );
    const buttonLabel =
      one(
        ".model-picker-button > span:not(.agent-mark):not(.effort-label):not(.model-speed-label)",
      )?.innerText ?? "";
    const buttonAriaLabel =
      one(".model-picker-button")?.getAttribute("aria-label") ?? "";
    if (
      buttonLabel !== chosen ||
      !buttonAriaLabel.replace(/\s+/g, " ").includes(chosen)
    )
      throw new Error(
        `follow_button_recipient ${JSON.stringify({ chosen, buttonLabel, buttonAriaLabel })}`,
      );
  };
  return { pick, original: () => original };
}
