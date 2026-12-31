import { useContext, useLayoutEffect, useRef } from "react";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { PreferencesContext } from "../preferences/runtime.js";
import { openItem } from "../inbox/navigate.js";
import type { Item } from "../inbox/items.js";
import { allows } from "./policy.js";
import { currentItem, type Signal } from "./projection.js";
import { desktopNotices, type NoticePort } from "./bridge.js";

function viewing() {
  return (
    document.visibilityState === "visible" &&
    document.hasFocus() &&
    !document.querySelector('[role="dialog"][aria-modal="true"]')
  );
}
// Mounted with each controller, including inactive projects. Never subscribe a
// second listener to Runner, and never replay a signal on a preference change.
export function useNotices(
  projects: ProjectNavigation,
  key: string,
  path: string | undefined,
  c: ConversationUiState,
  live: Item[],
  ready: boolean,
  port: NoticePort = desktopNotices,
) {
  const {
    general: { language, notices: p },
  } = useContext(PreferencesContext);
  const seen = useRef(new WeakSet<Signal>());
  const active = useRef(new Map<Signal, () => void>());
  const navigate = useRef<(s: Signal) => void>(() => {});
  const foreground = projects.active === key;
  useLayoutEffect(() => {
    const entries = active.current;
    function clear() {
      for (const dispose of entries.values()) dispose();
      entries.clear();
    }
    function focus() {
      if (foreground && viewing()) clear();
    }
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [foreground]);
  useLayoutEffect(() => {
    const entries = active.current;
    return () => {
      for (const dispose of entries.values()) dispose();
      entries.clear();
    };
  }, [path, key]);
  useLayoutEffect(() => {
    const list = c.desktopSignals ?? [];
    const entries = active.current;
    const row = projects.rows.find((r) => r.key === key && r.path === path);
    function item(s: Signal) {
      return ready &&
        row &&
        !row.sessions.some(
          (r) =>
            r.id === s.item.id &&
            r.threadId === s.item.thread &&
            r.marks?.archived,
        )
        ? currentItem(s, c, live, Date.now())
        : undefined;
    }
    function remove(s: Signal) {
      entries.get(s)?.();
      entries.delete(s);
    }
    navigate.current = (s) => {
      if (!entries.has(s)) return;
      const target = item(s);
      remove(s);
      if (
        !target ||
        !row ||
        row.selectedId !== target.id ||
        row.selectedThread !== target.thread ||
        document.querySelector('[role="dialog"][aria-modal="true"]')
      )
        return;
      openItem(projects, row, target);
    };
    if (!entries.size && !list.length) return;
    const here = foreground && viewing();
    for (const s of entries.keys())
      if (!list.includes(s) || !p.enabled || !p[s.category] || here || !item(s))
        remove(s);
    for (const s of list) {
      if (seen.current.has(s)) continue;
      seen.current.add(s);
      if (!allows(p, s.category, here, new Date()) || !item(s)) continue;
      for (const old of entries.keys()) {
        if (
          (s.item.kind === "failure" || s.item.kind === "unread") &&
          old.item.kind === s.item.kind
        )
          remove(old);
      }
      entries.set(
        s,
        port.show(s.category, language, () => navigate.current(s)),
      );
    }
  });
}
