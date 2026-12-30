// Run against the desktop portals, with the real workbench behind them.
type Wait = (label: string, condition: () => boolean) => Promise<void>;

function escape(mode = "plain") {
  const key = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
    repeat: mode === "repeat",
    isComposing: mode === "composition",
  });
  if (mode === "processing")
    Object.defineProperty(key, "keyCode", { value: 229 });
  document.activeElement!.dispatchEvent(key);
}

export async function verifyModalFocus(
  label: string,
  popup: HTMLElement,
  frame: () => Promise<void>,
) {
  await frame();
  const background = document.querySelector<HTMLElement>(
    ".composer-surface textarea:enabled",
  );
  const control = [
    ...popup.querySelectorAll<HTMLButtonElement>("button:enabled"),
  ].find((b) => b.getClientRects().length && !b.closest("[inert]"));
  if (!control || !background) throw Error(label + "_controls");
  control.focus();
  if (document.activeElement !== control) throw Error(label + "_inside");
  background.focus();
  if (!popup.contains(document.activeElement)) throw Error(label + "_escape");
  for (const mode of ["composition", "processing", "repeat"]) {
    escape(mode);
    await frame();
    if (
      !popup.matches("dialog[open]") ||
      !popup.contains(document.activeElement)
    )
      throw Error(label + "_" + mode);
  }
}

async function verifyOverlappingPortals(wait: Wait) {
  const { createElement: h, StrictMode } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { ModalBackground } =
    await import("../src/components/ui/ModalBackground.js");
  const { Modal } = await import("../src/components/ui/Modal.js");
  for (const initial of [false, true]) {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    host.inert = initial;
    const draw = (first: boolean, second: boolean) =>
      root.render(
        h(
          StrictMode,
          null,
          h(ModalBackground, {
            element: host,
            children: [first, second].map((open, i) =>
              h(Modal, {
                key: i,
                open,
                keepMounted: true,
                className: "focus-probe-" + i,
                label: "test",
                children: "test",
              }),
            ),
          }),
        ),
      );
    const count = () =>
      document.querySelectorAll("dialog[class*='focus-probe-'][open]").length;
    try {
      draw(true, true);
      await wait("two_open", () => count() === 2 && host.inert);
      draw(false, true);
      await wait("second_open", () => count() === 1);
      if (!host.inert) throw Error("background_released_early");
      draw(false, false);
      await wait("both_closed", () => !count() && host.inert === initial);
      draw(true, false);
      await wait("reopen", () => count() === 1 && host.inert);
    } finally {
      root.unmount();
      host.remove();
    }
    if (host.inert !== initial || count()) throw Error("background_unmount");
  }
}

export async function verifyModalReturn(
  wait: Wait,
  frame: () => Promise<void>,
) {
  // At startup the splash intentionally consumes the first plain Escape.
  document.querySelector<HTMLElement>(".startup-splash")?.click();
  await wait("splash_closed", () => !document.querySelector(".startup-splash"));
  await verifyOverlappingPortals(wait);
  const commandBox = document.querySelector<HTMLTextAreaElement>(
    ".composer-surface textarea",
  )!;
  commandBox.focus();
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(commandBox, "/");
  commandBox.dispatchEvent(new Event("input", { bubbles: true }));
  const commandDialog = () =>
    document.querySelector<HTMLElement>(".corax-commands");
  await wait("commands_open", () => !!commandDialog());
  await frame();
  if (document.activeElement !== commandBox)
    throw Error("commands_stole_focus");
  escape();
  await wait("commands_close", () => !commandDialog());
  await wait("commands_return", () => document.activeElement === commandBox);

  for (const [label, selector, dialog] of [
    ["settings", ".sidebar-settings-button", ".settings-page"],
  ]) {
    const button = document.querySelector<HTMLElement>(selector)!;
    button.focus();
    if (document.activeElement !== button) throw Error(label + "_trigger");
    button.click();
    const opened = () =>
      document.querySelector<HTMLElement>(`dialog${dialog}[open]`);
    await wait(label + "_open", () => !!opened());
    await verifyModalFocus(label, opened()!, frame);
    escape();
    await wait(label + "_close", () => !opened());
    try {
      await wait(label + "_return", () => document.activeElement === button);
    } catch {
      const active = document.activeElement;
      const target =
        active === document.body
          ? "body"
          : active?.closest("dialog")
            ? "dialog"
            : "other";
      throw Error(
        [
          label,
          "return",
          target,
          document.hidden ? "hidden" : "visible",
          document.hasFocus() ? "focused" : "blurred",
          button.closest("[inert]") ? "inert" : "free",
          button.isConnected ? "live" : "gone",
        ].join("_"),
      );
    }
  }
}
