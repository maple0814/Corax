import { useState, useLayoutEffect, useRef } from "react";
import {
  readMaterials,
  updateMaterials,
  type MaterialDraft,
  type MaterialEdit,
} from "./materials.js";
import type { ContextReference } from "@corax/protocol";
const empty: MaterialDraft = { items: [] };
export function useMaterials(owner: string, onChange: () => void) {
  const [drafts, setDrafts] = useState(() => new Map<string, MaterialDraft>());
  const [limit, warn] = useState<string>();
  const [recovery, hold] = useState(
    () => new Map<string, ContextReference[]>(),
  );
  const owners = new Set([...drafts.keys(), ...recovery.keys()]);
  const atCapacity = owners.size >= 32;
  const full = !owners.has(owner) && atCapacity;
  const saved = recovery.get(owner);
  const draft = drafts.get(owner) ?? empty;
  const live = useRef(draft);
  useLayoutEffect(() => {
    live.current = draft;
  }, [draft]);
  function edit(action: MaterialEdit, key = owner) {
    setDrafts((previous) => {
      const next = new Map(previous);
      const current = previous.get(key) ?? empty;
      const value = updateMaterials(current, action);
      if (value === current) return previous;
      next.delete(key);
      if (value.items.length || value.pending || value.error)
        next.set(key, value);

      return next;
    });
  }
  return {
    ...draft,
    full: limit === owner && full,
    saved,
    forget() {
      hold((prev) => {
        const next = new Map(prev);
        next.delete(owner);
        return next;
      });
    },
    keep(key: string) {
      if (!draft.items.length) return;
      hold((prev) => new Map(prev).set(key, draft.items));
    },
    canAdd: !full,
    atCapacity,
    blocked:
      !!draft.error ||
      !!draft.pending ||
      (full && limit === owner) ||
      (!!saved && !!draft.items.length),
    unchanged: () => live.current === draft,
    add(items: ContextReference[]) {
      if (full) {
        warn(owner);
        return;
      }
      onChange();
      edit({ type: "add", items });
    },
    remove(item: ContextReference) {
      onChange();
      edit({ type: "remove", item });
    },
    dismiss() {
      warn(undefined);
      edit({ type: "dismiss" });
    },
    clear() {
      edit({ type: "clear", items: draft.items });
    },
    restore(key: string, items = draft.items) {
      if (items.length) edit({ type: "add", items }, key);
    },
    async files(files: File[]) {
      if (full) {
        warn(owner);
        return;
      }
      if (draft.pending) return;
      onChange();
      const id = crypto.randomUUID();
      edit({ type: "read", id });
      const items = await readMaterials(files).catch(() => []);
      edit({ type: "add", items, id });
    },
  };
}
export type MaterialsControl = ReturnType<typeof useMaterials>;
