import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
} from "react";
import { labelImport, sessionRows, type SessionRow } from "./session-labels.js";
import type { SearchMessages } from "./message-search.js";
import type { HistoryTarget } from "./import-selection.js";
import type { CoraxRunnerClient, RunnerState } from "../runner/client.js";
import type { TranslationKey } from "../i18n/index.js";
import { restoreSelection } from "./restore-selection.js";
import { WindowSelection } from "./window-selection.js";
import type {
  ConversationAction,
  ConversationUiState,
} from "./conversation-state.js";
import type { CoraxCommandResultEnvelope, SessionPage } from "@corax/protocol";
import { HistoryPages, mergeHistory } from "./history-pages.js";

type ListedSessions = {
  result: CoraxCommandResultEnvelope;
  titlesSupported?: boolean;
};

export function useSessionHistory(
  runner: CoraxRunnerClient,
  current: RefObject<ConversationUiState>,
  dispatch: Dispatch<ConversationAction>,
  setRunnerState: Dispatch<RunnerState>,
  setFailure: Dispatch<TranslationKey | undefined>,
  selection: WindowSelection,
) {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [sessionTitlesSupported, setSessionTitlesSupported] =
    useState<boolean>();
  const generation = useRef(0);
  const restoreRequest = useRef(0);
  const listRequest = useRef(0);
  const titleProbe = useRef(0);
  const restoring = useRef(false);
  const pages = useRef(new HistoryPages());
  const paging = useRef(false);
  const hasPaged = useRef(false);
  const [page, setPage] = useState<{
    more: boolean;
    busy: boolean;
    failed: boolean;
  }>({ more: false, busy: false, failed: false });
  const invalidate = useCallback(() => {
    generation.current++;
    restoreRequest.current++;
    listRequest.current++;
    restoring.current = false;
    pages.current = new HistoryPages();
    paging.current = false;
    hasPaged.current = false;
    setSessionTitlesSupported(undefined);
    setPage({ more: false, busy: false, failed: false });
  }, []);
  const listSessions = useCallback(
    async (
      page: SessionPage,
      current: () => boolean,
    ): Promise<ListedSessions> => {
      const base = { type: "session.list" as const, page };
      const titled = await runner.command({ ...base, includeTitles: true });
      if (titled.ok) return { result: titled, titlesSupported: true };
      if (
        titled.error?.code !== "invalid_command_envelope" &&
        titled.error?.code !== "capability_unavailable"
      )
        return { result: titled };
      if (!current()) return { result: titled };
      return {
        result: await runner.command(base),
        titlesSupported: false,
      };
    },
    [runner],
  );
  const refreshSessions = useCallback(async () => {
    const request = ++listRequest.current;
    const titleRequest = ++titleProbe.current;
    const epoch = generation.current;
    const workspace = runner.workspace;
    const connected = runner.connectionGuard();
    if (!workspace) throw new Error("history_unavailable");
    const current = () =>
      request === listRequest.current &&
      epoch === generation.current &&
      runner.workspace === workspace &&
      connected();
    const listed = await listSessions({ limit: 5 }, current);
    const result = listed.result;
    if (!result.ok || !result.sessions || runner.workspace !== workspace)
      throw new Error("history_unavailable");
    const list = result.sessions;
    if (current()) {
      if (
        titleRequest === titleProbe.current &&
        listed.titlesSupported !== undefined
      )
        setSessionTitlesSupported(listed.titlesSupported);
      selection.verify(workspace, list);
      pages.current.record(list, result.nextSessionCursor);
      setSessions((previous) => mergeHistory(previous, list, true));
      const more = !!pages.current.next;
      const busy = paging.current;
      setPage((previous) => ({
        more,
        busy,
        failed: previous.failed,
      }));
    }
    return list;
  }, [runner, selection, listSessions]);
  const loadMoreSessions = useCallback(async () => {
    const before = pages.current.next;
    const workspace = runner.workspace;
    if (!before || paging.current || !workspace) return;
    paging.current = true;
    const titleRequest = ++titleProbe.current;
    const epoch = generation.current;
    const connected = runner.connectionGuard();
    const current = () =>
      epoch === generation.current &&
      runner.workspace === workspace &&
      connected();
    setPage((p) => ({ ...p, busy: true, failed: false }));
    try {
      const listed = await listSessions({ limit: 20, before }, current);
      const result = listed.result;
      if (!current()) return;
      if (!result.ok || !result.sessions)
        throw new Error("history_unavailable");
      if (
        titleRequest === titleProbe.current &&
        listed.titlesSupported !== undefined
      )
        setSessionTitlesSupported(listed.titlesSupported);
      selection.verify(workspace, result.sessions);
      pages.current.record(result.sessions, result.nextSessionCursor, before);
      hasPaged.current = true;
      setSessions((previous) =>
        mergeHistory(previous, result.sessions!, false),
      );
      setPage({ more: !!pages.current.next, busy: false, failed: false });
    } catch {
      if (current()) setPage((p) => ({ ...p, busy: false, failed: true }));
    } finally {
      if (epoch === generation.current) paging.current = false;
    }
  }, [runner, selection, listSessions]);
  const searchMessages = useCallback<SearchMessages>(
    async (query, before) => {
      const epoch = generation.current;
      const connected = runner.connectionGuard();
      const workspace = runner.workspace;
      if (!workspace) throw Error("history_unavailable");
      const result = await runner.command({
        type: "session.search",
        query,
        ...(before === undefined ? {} : { before }),
      });
      if (
        !result.ok ||
        !result.messageSearch ||
        !connected() ||
        epoch !== generation.current ||
        runner.workspace !== workspace
      )
        throw Error("history_unavailable");
      return result.messageSearch;
    },
    [runner],
  );
  const renameSession = useCallback(
    async (sessionId: string, title: string): Promise<boolean> => {
      const workspace = runner.workspace;
      if (!workspace) return false;
      const epoch = generation.current;
      const connected = runner.connectionGuard();
      const current = () =>
        epoch === generation.current &&
        connected() &&
        runner.workspace === workspace;
      const result = await runner.command({
        type: "session.rename",
        sessionId,
        title,
      });
      if (
        result.error?.code === "invalid_command_envelope" ||
        result.error?.code === "capability_unavailable"
      ) {
        if (current()) setSessionTitlesSupported(false);
        return false;
      }
      if (
        !result.ok ||
        result.sessionId !== sessionId ||
        result.sessionTitle !== title ||
        !current()
      )
        return false;
      setSessionTitlesSupported(true);
      setSessions((previous) =>
        previous.map((row) =>
          row.id === sessionId && row.workspace === workspace
            ? { ...row, title }
            : row,
        ),
      );
      return true;
    },
    [runner],
  );
  const restore = useCallback(
    async (
      target: HistoryTarget | { cold: boolean; replacement?: boolean },
    ) => {
      if (restoring.current) return;
      restoring.current = true;
      const request = ++restoreRequest.current;
      setRunnerState("connecting");
      try {
        const list = "cold" in target ? await refreshSessions() : undefined;
        if (request !== restoreRequest.current) return;
        const reconnect =
          "cold" in target && !target.cold ? current.current : undefined;
        const replacement =
          "cold" in target && target.cold && target.replacement;
        const remembered =
          "cold" in target && target.cold && list && runner.workspace
            ? replacement
              ? selection.replacement(
                  runner.workspace,
                  list,
                  !!pages.current.next,
                )
              : selection.cold(runner.workspace, list, !!pages.current.next)
            : undefined;
        const selected =
          "sessionId" in target
            ? target.sessionId
            : target.cold
              ? remembered?.id
              : reconnect?.sessionId;
        if (selected) {
          const imported = "sessionId" in target ? target.imported : undefined;
          const opened = await restoreSelection(
            runner,
            selected,
            replacement ? "replacement" : reconnect,
            () => request === restoreRequest.current,
            dispatch,
            selected === current.current.sessionId
              ? current.current.threadId
              : "sessionId" in target
                ? target.threadId
                : remembered?.threadId,
            imported,
          );
          if (opened && request === restoreRequest.current)
            setSessions((previous) => {
              const rows = previous.some((row) => row.id === opened.id)
                ? previous
                : sessionRows(previous, [...previous, opened]);
              return imported
                ? labelImport(rows, opened, imported.title)
                : rows;
            });
        }
        if (request === restoreRequest.current) {
          setRunnerState("ready");
          return true;
        }
      } catch {
        if (request !== restoreRequest.current) return;
        runner.disconnect();
        setFailure("historyUnavailable");
        setRunnerState("error");
      } finally {
        if (request === restoreRequest.current) restoring.current = false;
      }
    },
    [
      runner,
      dispatch,
      current,
      setFailure,
      setRunnerState,
      refreshSessions,
      selection,
    ],
  );
  return {
    sessions,
    setSessions,
    refreshSessions,
    restore,
    restoring,
    invalidate,
    sessionPage: { ...page, firstPageOnly: !hasPaged.current },
    loadMoreSessions,
    searchMessages,
    renameSession,
    sessionTitlesSupported,
  };
}
