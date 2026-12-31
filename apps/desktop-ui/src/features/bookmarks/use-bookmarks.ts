import { useCallback, useEffect, useRef, useState } from "react";
import { anchorKey, type Anchor, type DeskResult } from "@corax/protocol";
import type { CallDesk } from "../composer/desk-client.js";
import type {
  ConversationUiState,
  ConversationMessage,
} from "../../app/conversation-state.js";
import type { TranslationKey } from "../../i18n/index.js";
type Page = Extract<DeskResult, { kind: "bookmarks" }>;
export function useBookmarks(
  call: CallDesk,
  enabled: boolean,
  c: ConversationUiState,
  organization: string,
) {
  const [page, set] = useState<{ owner: CallDesk; data: Page }>();
  const [error, fail] = useState<TranslationKey>();
  const [busy, pending] = useState(false);
  const generation = useRef(0),
    lock = useRef(false);
  const load = useCallback(
    async (warning?: TranslationKey) => {
      const token = ++generation.current;
      pending(true);
      try {
        const data = await call({ kind: "bookmarks" });
        if (token === generation.current) {
          set({ owner: call, data });
          fail(warning);
        }
      } catch {
        if (token === generation.current) {
          set(undefined);
          fail("bookmarkError");
        }
      } finally {
        if (token === generation.current) pending(false);
      }
    },
    [call],
  );
  useEffect(() => {
    if (enabled) void load();
    else {
      set(undefined);
      fail(undefined);
    }
    return () => {
      generation.current++;
      lock.current = false;
    };
  }, [enabled, load, organization]);
  const data = enabled && page?.owner === call ? page.data : undefined;
  const items = data?.items ?? [];
  async function change(anchor: Anchor, saved: boolean) {
    if (!data || busy || lock.current) return;
    lock.current = true;
    pending(true);
    const token = generation.current;
    let warning: TranslationKey | undefined;
    try {
      const res = await call({
        kind: "bookmark",
        anchor,
        saved,
        revision: data.revision,
      });
      if (
        res.revision !== data.revision + 1 ||
        anchorKey(res.anchor) !== anchorKey(anchor) ||
        res.saved !== saved
      )
        throw Error("desk_scope");
    } catch (e) {
      warning =
        e instanceof Error && e.message === "desk_limit"
          ? "bookmarkLimit"
          : "bookmarkError";
    }
    if (token === generation.current) {
      lock.current = false;
      await load(warning);
    }
  }
  function action(message: ConversationMessage) {
    const { sessionId: group, threadId: thread } = c;
    if (
      !group ||
      !thread ||
      !message.firstSeq ||
      !data ||
      c.selectionBlocked ||
      c.historyReadOnly ||
      message.streaming ||
      message.incomplete ||
      message.delivery ||
      message.compaction ||
      message.role === "system"
    )
      return;
    const anchor = {
      group,
      thread,
      seq: message.firstSeq,
      message: message.id,
    };
    const saved = items.some(
      (item) => anchorKey(item.anchor) === anchorKey(anchor),
    );
    return { anchor, saved, busy, toggle: () => void change(anchor, !saved) };
  }
  return {
    items,
    error,
    busy,
    action,
    refresh: () => {
      if (!lock.current) void load();
    },
    remove: (anchor: Anchor) => void change(anchor, false),
  };
}
export type Bookmarks = ReturnType<typeof useBookmarks>;
