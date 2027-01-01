import { useSystemFonts } from "./FontProvider.js";
import { isLocalFont, resolveFontStack } from "./font-catalog.js";
import { invoke } from "@tauri-apps/api/core";
import { createContext, useContext, useEffect, useLayoutEffect } from "react";
import { composingKey } from "./keyboard.js";
import {
  defaultPreferences,
  type DesktopPreferences,
  type GeneralPreferences,
} from "./model.js";

export const PreferencesContext = createContext(defaultPreferences);
export function useTimestamp() {
  const { general } = useContext(PreferencesContext);
  return (iso: string, withDate = false) =>
    formatTimestamp(iso, general, withDate);
}
export function formatTimestamp(
  iso: string,
  { language, timeFormat }: GeneralPreferences,
  withDate: boolean,
) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  const cycle =
    timeFormat === "locale"
      ? new Intl.DateTimeFormat(undefined, {
          hour: "numeric",
        }).resolvedOptions().hourCycle
      : timeFormat === "12-hour"
        ? "h12"
        : "h23";
  return new Intl.DateTimeFormat(language, {
    dateStyle: withDate ? "medium" : undefined,
    timeStyle: "short",
    hourCycle: cycle,
  }).format(date);
}
export function shouldSend(
  event: Pick<
    KeyboardEvent,
    | "key"
    | "isComposing"
    | "shiftKey"
    | "altKey"
    | "metaKey"
    | "ctrlKey"
    | "repeat"
    | "keyCode"
  >,
  shortcut: GeneralPreferences["sendShortcut"],
) {
  if (
    event.key !== "Enter" ||
    composingKey(event) ||
    event.repeat ||
    event.shiftKey ||
    event.altKey
  )
    return false;
  return shortcut === "enter" || event.metaKey || event.ctrlKey;
}
export function useDesktopAppearance({
  general,
  appearance: a,
}: DesktopPreferences) {
  const {
    catalog: { rows },
  } = useSystemFonts(
    [a.interfaceFont, a.inputFont, a.codeFont].some(isLocalFont),
  );
  useEffect(() => {
    if (
      !navigator.platform.startsWith("Mac") ||
      !("__TAURI_INTERNALS__" in window)
    )
      return;
    // The bundled icon remains available if the native shell cannot apply the palette.
    void invoke<void>("set_dock_palette", { palette: a.palette }).catch(
      () => {},
    );
  }, [a.palette]);
  useLayoutEffect(() => {
    const os = window.matchMedia("(prefers-color-scheme: light)");
    const root = document.documentElement;
    const attributes = [
      "lang",
      "data-theme",
      "data-preset",
      "data-palette",
      "data-contrast",
      "data-chat-width",
      "data-chat-text-size",
      "data-code-wrap",
      "data-motion",
      "data-glass",
    ];
    const before = attributes.map(
      (name) => [name, root.getAttribute(name)] as const,
    );
    const props = [
      "font-size",
      "--font-ui",
      "--font-input",
      "--font-mono",
      "--input-size",
      "--code-size",
      "--glass-opacity",
      "--panel-duration",
    ].map((name) => [name, root.style.getPropertyValue(name)] as const);
    const resolve = () => {
      root.dataset.theme =
        a.theme === "system" ? (os.matches ? "light" : "dark") : a.theme;
    };
    root.lang = general.language;
    resolve();
    Object.assign(root.dataset, {
      preset: a.preset,
      palette: a.palette,
      contrast: a.contrast,
      chatWidth: a.chatWidth,
      chatTextSize: a.chatTextSize,
      codeWrap: a.codeWrap ? "on" : "off",
      motion: a.reduceMotion ? "reduced" : "full",
      glass: a.glassOpacity === 100 ? "solid" : "blur",
    });
    root.style.setProperty(
      "--font-ui",
      resolveFontStack(a.interfaceFont, rows, "prose") ?? "var(--system-font)",
    );
    root.style.setProperty(
      "--font-input",
      a.inputFont === "inherit"
        ? "var(--font-ui)"
        : (resolveFontStack(a.inputFont, rows, "prose") ?? "var(--font-ui)"),
    );
    root.style.setProperty(
      "--font-mono",
      resolveFontStack(a.codeFont, rows, "code") ?? "var(--system-mono)",
    );
    root.style.fontSize = `${a.interfaceSize}px`;
    root.style.setProperty("--input-size", `${a.inputSize}px`);
    root.style.setProperty("--code-size", `${a.codeSize}px`);
    root.style.setProperty("--glass-opacity", `${a.glassOpacity}%`);
    root.style.setProperty("--panel-duration", `${a.panelDuration}ms`);
    os.addEventListener("change", resolve);
    return () => {
      os.removeEventListener("change", resolve);
      for (const [name, value] of before) {
        if (value === null) root.removeAttribute(name);
        else root.setAttribute(name, value);
      }
      for (const [name, value] of props) root.style.setProperty(name, value);
    };
  }, [general.language, a, rows]);
}
