import { chooseDropdown } from "./dropdown-window.js";
// Synthetic records; the real history window separately checks its native list request.
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import type { MemoryCommand, MemoryRecord } from "@corax/protocol";
import { MemoryInspector } from "../src/features/memory/MemoryInspector.js";
import { translate } from "../src/i18n/index.js";

export async function verifyMemoryTargets(
  wait: (name: string, condition: () => unknown) => Promise<void>,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("memory_target_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const calls: MemoryCommand[] = [];
  const entry = (value: string): MemoryRecord => ({
    id: value,
    key: "tone",
    value,
    owner: "sample",
    scope: "execution",
    state: "active",
    source: "user",
    provenance: "manual",
    confidence: 1,
    redacted: false,
    created: 1,
    updated: 1,
    expires: 2,
  });
  let release: (() => void) | undefined;
  async function api(command: MemoryCommand) {
    calls.push(command);
    if (command.executor === "saved-b") {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return [entry("delayed-b")];
    }
    return [entry(command.executor ?? "thread-a")];
  }
  const picker = () =>
    host.querySelector<HTMLButtonElement>("#memory > label .ui-select")!;
  const choose = (value: string) => {
    chooseDropdown(picker(), value);
  };
  const text = () => host.querySelector("article p")?.textContent;
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      const model = language === "zh-CN" ? undefined : "explicit-a";
      const expected = model ?? "thread-a";
      calls.length = 0;
      release = undefined;
      root.render(
        h(MemoryInspector, {
          key: language,
          t: (key) => translate(language, key),
          sessionId: "sample",
          model,
          api,
          providers: {
            providers: [],
            pending: false,
            plan: "",
            exec: "saved-b",
          },
        }),
      );
      await wait("memory_initial", () => text() === expected);
      if (
        picker().value !== "native" ||
        !picker().labels?.[0].textContent?.includes(
          translate(language, "memoryManageModel"),
        )
      )
        throw new Error("memory_target_default");
      choose("candidate");
      await wait("memory_request", () => release && !text());
      choose("native");
      await wait("memory_return", () => text() === expected);
      const resolve = release as (() => void) | undefined;
      resolve!();
      await new Promise<void>((done) => setTimeout(done, 0));
      if (
        text() !== expected ||
        calls.length !== 3 ||
        calls.some(
          (c, i) =>
            c.type !== "memory.list" ||
            c.executor !== (i === 1 ? "saved-b" : model) ||
            c.native !== (i === 1 || model ? undefined : true),
        )
      )
        throw new Error("memory_target_stale");
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
