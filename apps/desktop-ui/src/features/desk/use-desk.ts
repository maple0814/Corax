import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { conversationScope } from "../../app/window-selection.js";
import { paneSizes, type WorkPanel } from "../../app/workbench.js";
import type { Anchor } from "../conversation/use-transcript-scroll.js";
import {
  resourceKey,
  surface,
  type Resource,
  type Revision,
} from "./resources.js";

export type Density = "brief" | "standard" | "detailed" | "full";
type Position = {
  revision?: Revision;
  diagram?: {
    id: string;
    createdAt: string;
    basis: string;
    node?: number;
    view: "sequence" | "flow";
  };
  trail?: { query: string; limit: number };
};
type Tab = {
  resource: Resource;
  id: string;
  top: number;
  expanded?: readonly string[];
  position?: Position;
};
type State = {
  diff?: {
    turn: string;
    file?: string;
    changes: import("@corax/protocol").ChangeSet;
  };
  disclosures: ReadonlyMap<string, boolean>;
  tabs: Tab[];
  recent: Tab[];
  trail: string[];
  current?: string;
  visible: boolean;
  wide: boolean;
  width: number;
  density: Density;
  anchor?: Anchor;
};
const empty = (): State => ({
  disclosures: new Map(),
  tabs: [],
  recent: [],
  trail: [],
  visible: false,
  wide: false,
  width: paneSizes.right.initial,
  density: "standard",
});
const find = (s: State, id = s.current) => s.tabs.find((tab) => tab.id === id);
function go(s: State, r: Resource): State {
  const id = resourceKey(r);
  const existing = find(s, id);
  if (existing === find(s) && existing && s.visible && r.kind !== "diagram")
    return s;
  const old = existing ?? s.recent.find((x) => x.id === id);
  const tab = { top: 0, ...old, resource: r, id };
  const tabs = existing
    ? s.tabs.map((x) => (x.id === id ? tab : x))
    : [...s.tabs, tab].slice(-20);
  const trail =
    s.current && s.current !== id
      ? [...s.trail, s.current].slice(-40)
      : s.trail;
  return {
    ...s,
    visible: true,
    current: id,
    tabs,
    trail,
    recent: s.recent.filter((x) => x.id !== id),
  };
}
function previous(s: State) {
  let index = s.trail.length - 1;
  while (
    index >= 0 &&
    (s.trail[index] === s.current || !find(s, s.trail[index]))
  )
    index--;
  return index < 0
    ? undefined
    : { ...s, current: s.trail[index], trail: s.trail.slice(0, index) };
}
function remove(s: State, id?: string): State {
  const tabs = id ? s.tabs.filter((x) => x.id !== id) : [];
  const recent = [
    ...s.recent,
    ...s.tabs.filter((x) => x.id !== "overview" && (!id || x.id === id)),
  ].slice(-8);
  const next = {
    ...s,
    tabs,
    recent,
    diff: [...tabs, ...recent].some((tab) => tab.id === "diff")
      ? s.diff
      : undefined,
    trail: s.trail.filter((key) => tabs.some((x) => x.id === key)),
  };
  if (!tabs.length)
    return { ...next, visible: false, wide: false, current: undefined };
  if (s.current !== id) return next;
  return previous(next) ?? { ...next, current: tabs.at(-1)?.id };
}
export function useSessionDesk(
  workspace: string | undefined,
  c: ConversationUiState,
) {
  const owner = conversationScope(workspace, c);
  const scope = JSON.stringify([
    owner ?? workspace,
    !!owner,
    c.rebuiltAt,
    c.lastCloseEvent,
  ]);
  const [sessions, save] = useState(() => new Map<string, State>());
  const state = sessions.get(scope) ?? empty();
  const update = useCallback(
    (fn: (s: State) => State) =>
      save((prior) => {
        const value = prior.get(scope) ?? empty();
        const next = fn(value);
        if (value === next) return prior;
        const map = new Map(prior);
        map.delete(scope);
        map.set(scope, next);
        if (map.size > 24) map.delete(map.keys().next().value!);
        return map;
      }),
    [scope],
  );
  const current = find(state);
  const navigate = useCallback(
    (r: Resource) => update((s) => go(s, r)),
    [update],
  );
  const setPanel = useCallback(
    (request?: React.SetStateAction<WorkPanel | undefined>) =>
      update((s) => {
        const tab = find(s);
        const panel =
          typeof request === "function"
            ? request(s.visible && tab ? surface(tab.resource) : undefined)
            : request;
        return panel
          ? go(s, { kind: "panel", panel })
          : { ...s, visible: false, wide: false };
      }),
    [update],
  );
  return {
    state,
    scope,
    current,
    showDiff: (
      turn: string,
      changes: import("@corax/protocol").ChangeSet,
      file?: string,
    ) =>
      update((s) =>
        go(
          { ...s, diff: { turn, changes, file } },
          { kind: "panel", panel: "diff" },
        ),
      ),
    rememberAnchor: useCallback(
      (anchor?: Anchor) =>
        update((s) => (anchor || s.anchor ? { ...s, anchor } : s)),
      [update],
    ),
    rememberPosition: useCallback(
      (id: string, position: Position) =>
        update((s) => {
          const replace = (tab: Tab) =>
            tab.id === id ? { ...tab, position } : tab;
          if (!find(s, id) && !s.recent.some((x) => x.id === id)) return s;
          return {
            ...s,
            tabs: s.tabs.map(replace),
            recent: s.recent.map(replace),
          };
        }),
      [update],
    ),
    panel: state.visible && current ? surface(current.resource) : undefined,
    navigate,
    setPanel,
    canBack: !!previous(state),
    back: () => update((s) => previous(s) ?? s),
    close: (id?: string) => update((s) => remove(s, id)),
    resume: () => update((s) => go(s, { kind: "panel", panel: "overview" })),
    maximize: useCallback(
      () => update((s) => ({ ...s, wide: !s.wide })),
      [update],
    ),
    resize: (width: number) =>
      update((s) => (s.width === width ? s : { ...s, width })),
    density: (density: Density) => update((s) => ({ ...s, density })),
    disclose: (key: string, open: boolean) =>
      update((s) => {
        const disclosures = new Map(s.disclosures);
        disclosures.delete(key);
        disclosures.set(key, open);
        if (disclosures.size > 128)
          disclosures.delete(disclosures.keys().next().value!);
        return { ...s, disclosures };
      }),
    bookmark: useCallback(
      (id: string, top: number, expanded: string[]) =>
        update((s) => {
          const inList = (tab: Tab) =>
            tab.id === id ? { ...tab, top, expanded } : tab;
          if (!find(s, id) && !s.recent.some((x) => x.id === id)) return s;
          return {
            ...s,
            tabs: s.tabs.map(inList),
            recent: s.recent.map(inList),
          };
        }),
      [update],
    ),
  };
}
export type Desk = ReturnType<typeof useSessionDesk>;
export const DeskContext = createContext<Desk | undefined>(undefined);
export const useDesk = () => useContext(DeskContext);

// Only retain navigation on unmount. Never cache a runnable form or event data.
export function useTabPosition(position: Position) {
  const desk = useDesk();
  const id = desk?.current?.id,
    save = desk?.rememberPosition;
  const last = useRef(position);
  useLayoutEffect(() => {
    last.current = position;
  });
  useLayoutEffect(
    () => () => {
      if (id && save) save(id, last.current);
    },
    [id, save],
  );
}

// Restore only disclosure identities supplied by the view, never form values.
export function useDeskScroll(open: boolean) {
  const desk = useDesk();
  const ref = useRef<HTMLDivElement>(null);
  const tab = open ? desk?.current : undefined;
  const id = tab?.id,
    scope = desk?.scope,
    bookmark = desk?.bookmark;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !id || !bookmark) return;
    const details = () =>
      Array.from(
        node.querySelectorAll<HTMLDetailsElement>("details[data-reading]"),
      );
    if (tab?.expanded)
      for (const d of details())
        d.open = tab.expanded.includes(d.dataset.reading!);
    if (!node.contains(document.activeElement)) node.scrollTop = tab?.top ?? 0;
    let top = node.scrollTop,
      expanded = tab?.expanded ?? [];
    const note = () => {
      top = node.scrollTop;
      expanded = details()
        .filter((d) => d.open)
        .map((d) => d.dataset.reading!)
        .slice(-64);
    };
    note();
    node.addEventListener("scroll", note);
    node.addEventListener("toggle", note, true);
    return () => {
      node.removeEventListener("scroll", note);
      node.removeEventListener("toggle", note, true);
      bookmark(id, top, [...expanded]);
    };
  }, [id, scope, bookmark]);
  return ref;
}
