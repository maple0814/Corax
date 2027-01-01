import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { ProviderCommand } from "@corax/protocol";
import { ProviderForm } from "../src/features/providers/ProviderForm.js";
import { chooseDropdown } from "./dropdown-window.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";

export function verifyTransports() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("transport_scope");
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  const t = (key: TranslationKey) => translate("zh-CN", key);
  const sent: ProviderCommand[] = [];
  function Probe() {
    return (
      <ProviderForm
        t={t}
        editor="new"
        busy={false}
        onSave={(v) => sent.push(v)}
        onClose={() => {}}
        onCredentialsChange={() => {}}
      />
    );
  }
  try {
    flushSync(() => root.render(<Probe />));
    const input = (name: string) =>
      mount.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
    for (const [value, expected] of [
      ["anthropic", "https://api.anthropic.com/v1"],
      ["gemini", "https://generativelanguage.googleapis.com/v1beta/openai"],
    ]) {
      chooseDropdown(mount.querySelector(".provider-form .ui-select"), value);
      if (input("key").value || input("baseUrl").value !== expected)
        throw Error("transport_reset");
      input("key").value = crypto.randomUUID();
      flushSync(() =>
        mount.querySelector<HTMLButtonElement>("button[type=submit]")!.click(),
      );
      const saved = sent.at(-1);
      if (
        saved?.action !== "save" ||
        saved.transport !== value ||
        saved.baseUrl !== expected ||
        input("key").value
      )
        throw Error("transport_save");
    }
    input("key").value = crypto.randomUUID();
    input("baseUrl").value = "https://gateway.example/v1";
    flushSync(() =>
      input("baseUrl").dispatchEvent(new Event("input", { bubbles: true })),
    );
    if (input("key").value || sent.length !== 2)
      throw Error("transport_address_reset");
  } finally {
    root.unmount();
    mount.remove();
  }
}
