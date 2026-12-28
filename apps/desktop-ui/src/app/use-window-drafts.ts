import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from "react";
import { textOwner } from "./window-selection.js";

type Binding = Parameters<typeof textOwner>[2];
type Drafts = ReadonlyMap<string, string>;

export function editDraft(
  drafts: Drafts,
  key: string,
  edit: SetStateAction<string>,
) {
  const previous = drafts.get(key) ?? "";
  const value = typeof edit === "function" ? edit(previous) : edit;
  if (value === previous) return drafts;
  const next = new Map(drafts);
  next.delete(key);
  if (value) next.set(key, value);
  if (next.size > 32) next.delete(next.keys().next().value!);
  return next;
}

// Only the text survives a trip to another conversation. Bind every setter
// to the render that produced it, including delayed failure callbacks.
export function useWindowDrafts(
  workspace: string | undefined,
  runner: string | undefined,
  conversation: Binding,
) {
  const [drafts, update] = useState<Drafts>(() => new Map());
  const key = textOwner(workspace, runner, conversation);
  const scratch = textOwner(workspace, runner, {});
  const owner = useMemo(() => ({ key, runner }), [key, runner]);
  const active = useRef<typeof owner | undefined>(undefined);
  useLayoutEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  const setDraft = useCallback(
    (edit: SetStateAction<string>) => {
      if (key && active.current === owner)
        update((before) => editDraft(before, key, edit));
    },
    [key, owner],
  );
  const edits = useRef(0);
  const edit = useCallback(
    (value: SetStateAction<string>) => {
      if (!key || active.current !== owner) return;
      edits.current++;
      setDraft(value);
    },
    [key, owner, setDraft],
  );
  // The same submission can move from a scratch composer to its first group.
  // Empty text alone cannot distinguish a deliberate clear from our send reset.
  const watchEdits = useCallback(() => {
    const start = edits.current;
    return () => edits.current === start;
  }, []);
  const refill = useCallback(
    (text: string, created?: Binding) => {
      const target = created ? textOwner(workspace, runner, created) : key;
      if (target)
        update((before) => editDraft(before, target, (s) => s || text));
    },
    [key, workspace, runner],
  );
  useLayoutEffect(
    () => () => {
      if (scratch) update((before) => editDraft(before, scratch, ""));
    },
    [scratch],
  );
  useLayoutEffect(
    () => () => {
      if (key)
        update((before) =>
          (before.get(key)?.length ?? 0) > 65536
            ? editDraft(before, key, "")
            : before,
        );
    },
    [key],
  );
  return {
    draft: (key && drafts.get(key)) || "",
    setDraft,
    edit,
    watchEdits,
    refill,
  };
}
