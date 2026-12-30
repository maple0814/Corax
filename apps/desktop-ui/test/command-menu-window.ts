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
  const opened = () =>
    document.querySelector<HTMLElement>('[data-testid="command-palette"]');
  const cmd = (name: string) =>
    Array.from(
      opened()?.querySelectorAll<HTMLButtonElement>(":scope > button") ?? [],
    ).find((b) => b.querySelector("code")?.textContent === "/corax " + name);
  const edit = async (value: string) => {
    box.focus();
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
            .querySelector('[data-testid="composer-routing"]')
            ?.textContent?.includes("打开 Corax")),
    );
  };
  await edit("/corax stop");
  await wait(
    "menu_idle",
    () =>
      document
        .querySelector('[data-testid="composer-routing"]')
        ?.textContent?.includes("没有可停止") &&
      box.form?.querySelector("button[type=submit]:disabled"),
  );
  box.form!.requestSubmit();
  if (box.value !== "/corax stop" || opened())
    throw new Error("idle_stop_lost");
  const openMenu = async (preserveDraft = false) => {
    if (preserveDraft) {
      const mac = navigator.platform.startsWith("Mac");
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "p",
          metaKey: mac,
          ctrlKey: !mac,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    } else {
      await edit("/");
    }
    await wait(
      "command_open",
      () => opened()?.getAttribute("aria-label") === "Corax 命令",
    );
    if (!preserveDraft && document.activeElement !== box)
      throw new Error("command_focus");
  };
  const closeMenu = () =>
    opened()!
      .querySelector<HTMLButtonElement>(
        '[data-testid="command-palette-close"]',
      )!
      .click();
  await openMenu();
  const commandCodes = Array.from(
    opened()!.querySelectorAll<HTMLButtonElement>("button code"),
  ).map((item) => item.textContent);
  if (
    commandCodes.includes("/plan") ||
    commandCodes.some((name) =>
      ["/corax orchestrate", "/corax delegate", "/corax parallel"].includes(
        name ?? "",
      ),
    ) ||
    !opened()!.textContent?.includes("Agent 原生命令") ||
    !opened()!.textContent?.includes("Corax 命令") ||
    commandCodes[0] !== "/goal" ||
    commandCodes[1] !== "/compact" ||
    !opened()!.textContent?.includes("/corax orchestrate")
  )
    throw new Error("command_layers");
  const options = () => [
    ...(opened()?.querySelectorAll<HTMLButtonElement>(
      "button.command-option",
    ) ?? []),
  ];
  await wait("codex_commands_visible", () => {
    const [goal, compact] = options();
    return [goal, compact].every((item) => {
      const rect = item?.getBoundingClientRect();
      return (
        rect?.width &&
        rect.height &&
        item.contains(
          document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          ),
        )
      );
    });
  });
  await wait("command_menu_layout", () => {
    const menu = opened();
    const menuRect = menu?.getBoundingClientRect();
    const composerRect = box.getBoundingClientRect();
    const description = menu?.querySelector<HTMLElement>(
      ".command-option-description",
    );
    return !!(
      menuRect &&
      Math.abs(
        menuRect.left +
          menuRect.width / 2 -
          (composerRect.left + composerRect.width / 2),
      ) < 2 &&
      menuRect.bottom <= composerRect.top &&
      description &&
      getComputedStyle(description).textAlign === "right"
    );
  });
  await edit("/comp");
  await wait(
    "compact_only",
    () =>
      options().length === 1 &&
      options()[0].disabled &&
      options()[0].querySelector("code")?.textContent === "/compact",
  );
  await edit("/go");
  await wait(
    "goal_only",
    () =>
      options().length === 1 &&
      !options()[0].disabled &&
      options()[0].querySelector("code")?.textContent === "/goal",
  );
  if (
    document.activeElement !== box ||
    box.form?.querySelector("button[type=submit]:enabled")
  )
    throw Error("goal_prefix");
  options()[0].click();
  await wait(
    "goal_fill",
    () => !opened() && box.value === "/goal " && document.activeElement === box,
  );
  const unknown = "/model other";
  await edit(unknown);
  await wait(
    "unknown_command",
    () =>
      document
        .querySelector(".composer-routing")
        ?.textContent?.includes("「> 」") &&
      box.form?.querySelector("button[type=submit]:disabled") &&
      !box.form?.querySelector(".plan-trigger"),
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
        !document.querySelector('[data-testid="composer-routing"]') &&
        box.form?.querySelector("button[type=submit]:enabled"),
    );
  }
  await edit("/sta");
  await wait("menu_filter", () =>
    opened()?.textContent?.includes("/corax status"),
  );
  const filtered = Array.from(
    opened()!.querySelectorAll<HTMLButtonElement>("button code"),
  ).map((item) => item.textContent);
  if (
    filtered.length !== 1 ||
    filtered[0] !== "/corax status" ||
    document.activeElement !== box
  )
    throw new Error("command_filter_focus");
  closeMenu();
  await edit("/review");
  await wait(
    "native_passthrough",
    () =>
      !opened() &&
      !document.querySelector('[data-testid="composer-routing"]') &&
      !!box.form?.querySelector("button[type=submit]:enabled"),
  );
  await openMenu();
  if (
    Array.from(opened()!.querySelectorAll("button code")).some((item) =>
      [
        "/plan",
        "/corax orchestrate",
        "/corax delegate",
        "/corax parallel",
      ].includes(item.textContent ?? ""),
    )
  )
    throw new Error("native_plan_button_retained");
  closeMenu();
  await edit("保留原文");
  await wait(
    "menu_clean",
    () => !document.querySelector('[data-testid="composer-routing"]'),
  );
  for (const [name, panel] of Object.entries({
    agents: "agents",
    status: "activity",
    summary: "implementation",
    workflow: "workflow",
  })) {
    await openMenu(true);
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
      .querySelector<HTMLButtonElement>(
        '[data-testid="activity-drawer-close"]',
      )!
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
          draftMenuQuery: undefined,
          stopTurn: async () => {
            calls.push(id);
          },
        }),
      ),
    );
  const stop = () =>
    document.querySelector<HTMLButtonElement>(
      ".corax-commands .command-stop:enabled",
    )!;
  try {
    render("A");
    await wait("command_mounted", () => dialog.current?.isConnected);
    const first = dialog.current!;
    first.showModal();
    await wait("command_english", () =>
      host.querySelector('.corax-commands[aria-label="Corax commands"]'),
    );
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
