import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { composingKey } from "../features/preferences/keyboard.js";

const options =
  ".thread-item:enabled, .history-pagination button:enabled, .message-hit:enabled, .lookup-next:enabled";
type PageFocus = {
  trigger: HTMLButtonElement;
  query: string;
  previous: Set<Element>;
};

export function useHistoryNavigation(
  query: string,
  open: boolean,
  loading: boolean,
) {
  const search = useRef<HTMLInputElement>(null);
  const pending = useRef<PageFocus | undefined>(undefined);
  function remember(trigger: HTMLButtonElement) {
    const nav = trigger.closest("nav");
    pending.current =
      nav && trigger === document.activeElement
        ? {
            trigger,
            query,
            previous: new Set(nav.querySelectorAll(".thread-item")),
          }
        : undefined;
  }
  useLayoutEffect(() => {
    const request = pending.current;
    if (!request) return;
    const nav = search.current?.closest("nav");
    const active = document.activeElement;
    if (
      !nav ||
      !open ||
      query !== request.query ||
      (active !== request.trigger && active !== document.body)
    ) {
      pending.current = undefined;
      return;
    }
    if (loading) return;
    pending.current = undefined;
    const added = Array.from(
      nav.querySelectorAll<HTMLButtonElement>(".thread-item:enabled"),
    ).find((row) => !request.previous.has(row));
    const target =
      added ??
      nav.querySelector<HTMLButtonElement>(
        ".history-pagination button:enabled",
      ) ??
      search.current;
    target?.focus();
  });
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      composingKey(event.nativeEvent) ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      (event.key !== "ArrowUp" && event.key !== "ArrowDown")
    )
      return;
    const input = search.current;
    const from = event.target;
    if (
      !input ||
      !(from instanceof HTMLElement) ||
      (from !== input && !from.matches(options))
    )
      return;
    if (from === input && (event.repeat || event.key === "ArrowUp")) return;
    const targets: HTMLElement[] = [
      input,
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(options),
    ];
    const index = targets.indexOf(from);
    if (index < 0) return;
    const next = targets[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) {
      event.preventDefault();
      pending.current = undefined;
      next.focus();
    }
  }
  return { search, navigate, remember };
}
