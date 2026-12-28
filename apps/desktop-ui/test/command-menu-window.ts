import type { ModalHandle } from "../src/components/ui/Modal.js";
import { createElement as h, createRef } from "react";
import { createRoot } from "react-dom/client";
import { CoraxCommands } from "../src/features/workbench/CoraxCommands.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { translate } from "../src/i18n/index.js";

type Wait = (name: string, predicate: () => unknown) => Promise<void>;
export async function verifyCommandMenu(
  wait: Wait,
  box: HTMLTextAreaElement,
  key: (element: HTMLElement, key: string, mode?: string) => KeyboardEvent,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("command_scope");
  const trigger =
    document.querySelector<HTMLButtonElement>(".command-trigger")!;
  const opened = () =>
    document.querySelector<HTMLDialogElement>(".corax-commands[open]");
  const cmd = (name: string) =>
    Array.from(
      opened()?.querySelectorAll<HTMLButtonElement>(":scope > button") ?? [],
    ).find((b) => b.querySelector("code")?.textContent === "/corax " + name);
  const edit = async (value: string) => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "menu_edit",
      () =>
        box.value === value &&
        (value !== "/corax" ||
          document
            .querySelector(".composer-routing")
            ?.textContent?.includes("打开 Corax")),
    );
  };
  await edit("/corax stop");
  await wait(
    "menu_idle",
    () =>
      document
        .querySelector(".composer-routing")
        ?.textContent?.includes("没有可停止") &&
      box.form?.querySelector("button[type=submit]:disabled"),
  );
  box.form!.requestSubmit();
  if (box.value !== "/corax stop" || opened())
    throw new Error("idle_stop_lost");
  await edit("/corax");
  for (const mode of ["composing", "legacy"]) {
    if (key(box, "Enter", mode).defaultPrevented || opened())
      throw new Error("command_ime");
  }
  key(box, "Enter");
  await wait(
    "command_open",
    () =>
      opened()?.getAttribute("aria-label") === "Corax 命令" &&
      cmd("stop")?.disabled,
  );
  if (opened()!.querySelectorAll(":scope > button").length !== 8)
    throw new Error("command_count");
  for (const name of ["orchestrate", "delegate", "parallel"]) {
    if (name !== "orchestrate") {
      await edit("检查付款流程");
      await wait(
        "menu_plain",
        () => !document.querySelector(".composer-routing"),
      );
      trigger.click();
      await wait("menu_task", () => cmd(name));
    }
    cmd(name)!.click();
    await wait(
      "menu_fill",
      () =>
        !opened() &&
        box.value ===
          "/corax " +
            name +
            " " +
            (name === "orchestrate" ? "" : "检查付款流程") &&
        document.activeElement === box,
    );
  }
  const unknown = "/model other";
  await edit(unknown);
  await wait(
    "unknown_command",
    () =>
      document
        .querySelector(".composer-routing")
        ?.textContent?.includes("「> 」") &&
      box.form?.querySelector("button[type=submit]:disabled") &&
      box.form?.querySelector(".native-plan-trigger:disabled") &&
      box.form?.querySelector(".plan-trigger:disabled"),
  );
  key(box, "Enter");
  box.form!.requestSubmit();
  if (String(box.value) !== unknown || opened())
    throw new Error("command_lost");
  for (const text of ["> " + unknown, "/tmp/report.md"]) {
    await edit(text);
    await wait(
      "quoted_command",
      () =>
        !document.querySelector(".composer-routing") &&
        box.form?.querySelector("button[type=submit]:enabled"),
    );
  }
  await edit("/review");
  await wait("menu_native", () =>
    document
      .querySelector(".composer-routing")
      ?.textContent?.includes("不支持"),
  );
  trigger.click();
  await wait("menu_unsupported", () => cmd("orchestrate"));
  if (
    !cmd("orchestrate")?.disabled ||
    !cmd("delegate")?.disabled ||
    !cmd("parallel")?.disabled
  )
    throw new Error("menu_native_wrapped");
  opened()!.querySelector<HTMLButtonElement>("header button")!.click();
  await edit("保留原文");
  await wait("menu_clean", () => !document.querySelector(".composer-routing"));
  for (const [name, panel] of Object.entries({
    agents: "agents",
    status: "activity",
    summary: "implementation",
    workflow: "workflow",
  })) {
    trigger.click();
    await wait("menu_view", () => cmd(name));
    cmd(name)!.click();
    await wait(
      "menu_" + name,
      () =>
        !opened() &&
        document.querySelector(
          '.activity-drawer.is-open [data-panel="' +
            panel +
            '"][aria-pressed="true"]',
        ),
    );
    if (String(box.value) !== "保留原文") throw new Error("menu_draft");
    document
      .querySelector<HTMLButtonElement>(".activity-drawer-close")!
      .click();
    await wait(
      "menu_close",
      () => !document.querySelector(".activity-drawer.is-open"),
    );
  }
  await edit("");
  await verifyStopConfirmation(wait);
}
async function verifyStopConfirmation(wait: Wait) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const dialog = createRef<ModalHandle>();
  const calls: string[] = [];
  const render = (id: string) =>
    root.render(
      h(
        PreferencesContext.Provider,
        {
          value: {
            ...defaultPreferences,
            general: { ...defaultPreferences.general, confirmStop: true },
          },
        },
        h(CoraxCommands, {
          key: id,
          t: (key) => translate("en-US", key),
          dialog,
          draft: "",
          write: () => {
            throw Error("busy_draft");
          },
          openPanel: () => {},
          canStop: true,
          ready: true,
          busy: true,
          status: "running",
          textOnly: false,
          stopTurn: async () => {
            calls.push(id);
          },
        }),
      ),
    );
  const stop = () =>
    document.querySelector<HTMLButtonElement>(
      "dialog[open] .command-stop:enabled",
    )!;
  try {
    render("A");
    await wait("command_english", () =>
      document.querySelector(
        '.corax-commands:not([open])[aria-label="Corax commands"]',
      ),
    );
    const first = dialog.current!;
    first.showModal();
    await wait("command_show", stop);
    stop().click();
    await wait("menu_armed", () =>
      stop()?.textContent?.includes("Confirm stop"),
    );
    if (calls.length) throw Error("menu_early");
    render("B");
    await wait(
      "menu_retired",
      () => dialog.current && dialog.current !== first && !dialog.current.open,
    );
    dialog.current!.showModal();
    await wait("command_show", stop);
    stop().click();
    await wait("menu_rearm", () =>
      stop()?.textContent?.includes("Confirm stop"),
    );
    if (calls.length) throw Error("menu_stale");
    stop().click();
    await wait(
      "menu_confirm",
      () => calls.join() === "B" && !dialog.current?.open,
    );
  } finally {
    root.unmount();
    host.remove();
  }
}
