import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SessionCursor, SessionSummary } from "@corax/protocol";
import type { useRunnerConversation } from "../../app/use-conversation.js";
import type { Library } from "../sessions/library.js";
import { liveItems, historyItem, type Item } from "./items.js";

type Page = { rows: SessionSummary[]; total: number; next?: SessionCursor };
const empty = (): Page => ({ rows: [], total: 0 });
function usePage(
  shelf: "reviews" | "outcomes",
  library: Library | undefined,
  signal: string,
) {
  const [state, set] = useState<{ page: Page; failed: boolean; busy: boolean }>(
    () => ({ page: empty(), failed: false, busy: false }),
  );
  const epoch = useRef(0);
  const load = useCallback(
    async (previous?: Page) => {
      if (!library) return;
      const token = ++epoch.current;
      set((old) => ({ ...old, busy: true, failed: false }));
      try {
        const result = await library.list(shelf, previous?.next);
        if (token !== epoch.current) return;
        const rows = new Map((previous?.rows ?? []).map((s) => [s.id, s]));
        for (const s of result.rows) rows.set(s.id, s);
        set({
          page: {
            rows: [...rows.values()],
            total: previous?.total ?? result.rows[0]?.inbox?.total ?? 0,
            next: result.next,
          },
          failed: false,
          busy: false,
        });
      } catch {
        if (token === epoch.current)
          set({ page: previous ?? empty(), failed: true, busy: false });
      }
    },
    [library, shelf],
  );
  useEffect(() => {
    if (!library) {
      set({ page: empty(), failed: false, busy: false });
      return;
    }
    set((old) => ({ ...old, busy: true }));
    const timer = setTimeout(() => void load(), 100);
    return () => {
      epoch.current++;
      clearTimeout(timer);
    };
  }, [library, signal, load]);
  return useMemo(
    () => ({
      ...state,
      more: () => void load(state.page.next ? state.page : undefined),
      retry: () => void load(),
    }),
    [state, load],
  );
}
export function useInbox(api: ReturnType<typeof useRunnerConversation>) {
  const c = api.conversation;
  const ready = api.runnerState === "ready" && !api.replaying;
  const [tick, check] = useState(0);
  const handoff = api.mainAgent?.review?.preview.digest;
  const live = useMemo(() => {
    const rows: Item[] = liveItems(c, ready, api.profile);
    if (ready && handoff && c.sessionId && c.threadId)
      rows.unshift({
        id: c.sessionId,
        thread: c.threadId,
        kind: "handoff",
        ref: handoff,
      });
    return rows;
  }, [
    handoff,
    c.sessionId,
    c.threadId,
    c.turnId,
    c.turnStatus,
    c.userInputs,
    c.approvals,
    c.settledTurnIds,
    c.historyReadOnly,
    c.selectionBlocked,
    ready,
    api.profile,
    tick,
  ]);
  useEffect(() => {
    const expiry = Math.min(...live.map((r) => r.expires ?? Infinity));
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(
      () => check((n) => n + 1),
      Math.min(2147483647, Math.max(0, expiry - Date.now() + 1)),
    );
    return () => clearTimeout(timer);
  }, [live]);
  const library =
    api.runnerState === "ready" &&
    api.sessions.some((s) => s.hasDraft !== undefined)
      ? api.library
      : undefined;
  const plan = c.plans?.at(-1),
    fact = c.facts?.at(-1);
  const signal = JSON.stringify([
    api.workspace,
    api.sessions.map((s) => [
      s.id,
      s.threadId,
      s.status,
      s.updatedAt,
      s.unreadSeq,
      s.title,
    ]),
    plan?.revision.revisionId,
    plan?.review?.decision,
    !!c.invalidPlan,
    fact && !fact.stepId ? [fact.runId, fact.state] : null,
  ]);
  const reviews = usePage("reviews", library, signal);
  const outcomes = usePage("outcomes", library, signal);
  return useMemo(
    () => ({
      live,
      items: [...reviews.page.rows, ...outcomes.page.rows].flatMap(historyItem),
      total: live.length + reviews.page.total + outcomes.page.total,
      busy: reviews.busy || outcomes.busy,
      failed: reviews.failed || outcomes.failed,
      more: !!(reviews.page.next || outcomes.page.next),
      load: () => {
        for (const p of [reviews, outcomes])
          if (p.failed) p.retry();
          else if (p.page.next) p.more();
      },
    }),
    [live, reviews, outcomes],
  );
}
export type InboxState = ReturnType<typeof useInbox>;
