import { resolveRun, type RunTarget } from "../features/workbench/run-rows.js";
import {
  useCallback,
  useEffect,
  useRef,
  useMemo,
  useLayoutEffect,
  useState,
  type ReactElement,
} from "react";
import {
  useTreeArrival,
  useTreeLaunch,
  type Arrival,
  type StartTree,
  type TreeOutcome,
} from "../features/worktrees/launch.js";
import { useNotices } from "../features/notifications/use-notices.js";
import type { NoticePort } from "../features/notifications/bridge.js";
import { useInbox, type InboxState } from "../features/inbox/use-inbox.js";
import type { InboxTarget } from "../features/inbox/items.js";
import type { SearchVisit } from "../features/global-search/visit.js";
import { invoke } from "@tauri-apps/api/core";
import {
  decodeProject,
  mergeProjects,
  sameProject,
  type OpenProject,
} from "../runner/workspace.js";
import { useRunnerConversation } from "./use-conversation.js";
import { CoraxRunnerClient } from "../runner/client.js";
import type { TranslationKey } from "../i18n/index.js";

type Api = ReturnType<typeof useRunnerConversation>;
export type ProjectPort = {
  notices?: NoticePort;
  list: () => Promise<unknown>;
  add: (expected?: string) => Promise<unknown>;
  close: (key: string) => Promise<void>;
  client: (slot?: OpenProject) => CoraxRunnerClient;
};
const desktop: ProjectPort = {
  list: () => invoke("open_projects"),
  add: (expected) => invoke("add_project", expected ? { expected } : {}),
  close: (key) => invoke("close_project", { key }),
  client: (slot) => new CoraxRunnerClient(slot),
};
function useProject(port: ProjectPort, slot?: OpenProject) {
  const client = useMemo(() => port.client(slot), [port, slot]);
  return useRunnerConversation(client);
}
type ProjectRuntime = Pick<
  Api,
  | "sessions"
  | "sessionPage"
  | "sessionTitlesSupported"
  | "openSession"
  | "loadMoreSessions"
  | "renameSession"
  | "previewSession"
> & {
  unassociated: boolean;
  library?: Api["library"];
  lookup?: Api["searchMessages"];
  selectedId?: string;
  selectedThread?: string;
  inbox?: InboxState;
  instances?: Api["conversation"]["instances"];
  busy: boolean;
  dirty: boolean;
  ready: boolean;
};
type Row = OpenProject & ProjectRuntime;
export type ProjectNavigation = {
  active: string;
  rows: Row[];
  pending: boolean;
  runTarget?: RunTarget;
  locateRun?: (target?: RunTarget) => void;
  visit?: SearchVisit;
  inboxTarget?: InboxTarget;
  goToInbox?: (target?: InboxTarget) => void;
  setVisit?: (visit?: SearchVisit) => void;
  failure?: TranslationKey;
  add: () => Promise<void>;
  withoutProject?: () => Promise<void>;
  startTree?: StartTree;
  openTree?: (path: string) => Promise<void>;
  activate: (key: string) => void;
  selectSession: (key: string, sessionId: string, threadId?: string) => void;
  loadMoreSessions: (key: string) => void;
  renameSession: (
    key: string,
    sessionId: string,
    title: string,
  ) => Promise<boolean>;
  close: (key: string) => Promise<void>;
  dismiss: () => void;
};
type Render = (
  api: Api,
  projects: ProjectNavigation,
  channels: Api["manageChannel"],
) => ReactElement;

// Only the foreground project mounts a workbench. Inactive controllers keep
// their socket and reducer, never a second DOM, keyboard handler or portal.
function ProjectController({
  slot,
  port,
  projects,
  render,
  channels,
  report,
  arrival,
}: {
  arrival?: Arrival;
  slot: OpenProject;
  port: ProjectPort;
  projects: ProjectNavigation;
  render: Render;
  channels: Api["manageChannel"];
  report: (key: string, runtime: ProjectRuntime) => void;
}) {
  const api = useProject(port, slot);
  useTreeArrival(arrival, api);
  const inbox = useInbox(api);
  useNotices(
    projects,
    slot.key,
    slot.path,
    api.conversation,
    inbox.live,
    api.runnerState === "ready" && !api.replaying,
    port.notices,
  );
  const visible = projects.active === slot.key;
  const dirty =
    !!api.draft || !!api.materials.items.length || !!api.materials.pending;
  const page = api.sessionPage;
  useLayoutEffect(
    () =>
      report(slot.key, {
        busy: api.isBusy,
        dirty,
        ready: api.runnerState === "ready",
        sessions: api.sessions,
        library: api.library,
        lookup: api.searchMessages,
        instances: api.conversation.instances,
        selectedId: api.conversation.sessionId,
        selectedThread: api.conversation.threadId,
        unassociated: api.unassociated,
        inbox,
        sessionPage: {
          more: page.more,
          busy: page.busy,
          failed: page.failed,
          firstPageOnly: page.firstPageOnly,
        },
        sessionTitlesSupported: api.sessionTitlesSupported,
        openSession: api.openSession,
        loadMoreSessions: api.loadMoreSessions,
        renameSession: api.renameSession,
        previewSession: api.previewSession,
      }),
    [
      slot.key,
      api.isBusy,
      api.runnerState,
      api.sessions,
      api.library,
      api.searchMessages,
      api.conversation.sessionId,
      api.conversation.threadId,
      api.conversation.instances,
      inbox,
      page.more,
      page.busy,
      page.failed,
      page.firstPageOnly,
      api.sessionTitlesSupported,
      api.openSession,
      api.loadMoreSessions,
      api.renameSession,
      api.previewSession,
      dirty,
      report,
    ],
  );
  return visible ? render(api, projects, channels) : null;
}
export function ProjectHost({
  render,
  port = desktop,
}: {
  render: Render;
  port?: ProjectPort;
}) {
  const primary = useProject(port);
  const primaryInbox = useInbox(primary);
  const launch = useTreeLaunch();
  useTreeArrival(
    launch.arrival?.key === "main" ? launch.arrival : undefined,
    primary,
  );
  const [inboxTarget, goToInbox] = useState<InboxTarget>();
  const [loading, setLoading] = useState(true);
  const [visit, setVisit] = useState<SearchVisit>();
  const [runTarget, setRunTarget] = useState<RunTarget>();
  const [slots, setSlots] = useState<OpenProject[]>([]);
  const [activity, setActivity] = useState<Record<string, ProjectRuntime>>({});
  const [active, activate] = useState("main");
  const [pendingSession, setPendingSession] = useState<
    { key: string; sessionId: string; threadId?: string } | undefined
  >();
  useEffect(() => {
    if (visit && (visit.target.key !== active || !rowsForVisit()))
      setVisit(undefined);
    function rowsForVisit() {
      return (
        visit &&
        (active === "main"
          ? visit.target.path === primary.historyScope
          : slots.some((s) => s.key === active && s.path === visit.target.path))
      );
    }
  }, [active, visit, primary.historyScope, slots]);
  useEffect(() => {
    if (
      inboxTarget &&
      (inboxTarget.key !== active ||
        (active === "main"
          ? primary.historyScope !== inboxTarget.path
          : !slots.some(
              (s) => s.key === active && s.path === inboxTarget.path,
            )))
    )
      goToInbox(undefined);
  }, [active, inboxTarget, primary.historyScope, slots]);
  const [pending, setPending] = useState(false);
  const [failure, fail] = useState<TranslationKey>();
  const inFlight = useRef(false);
  const report = useCallback(
    (key: string, runtime: ProjectRuntime) =>
      setActivity((prev) => ({ ...prev, [key]: runtime })),
    [],
  );
  useEffect(() => {
    let current = true;
    void port
      .list()
      .then((value) => {
        if (current) setSlots(mergeProjects([], value));
      })
      .catch(() => {
        if (current && (port !== desktop || "__TAURI_INTERNALS__" in window))
          fail("workspaceSelectionFailed");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [port]);
  const rows: Row[] = [
    ...(primary.historyScope
      ? [
          {
            key: "main",
            path: primary.historyScope,
            busy: primary.isBusy,
            dirty:
              !!primary.draft ||
              !!primary.materials.items.length ||
              !!primary.materials.pending,
            library: primary.library,
            lookup: primary.searchMessages,
            instances: primary.conversation.instances,
            selectedId: primary.conversation.sessionId,
            selectedThread: primary.conversation.threadId,
            unassociated: primary.unassociated,
            inbox: primaryInbox,
            ready: primary.runnerState === "ready",
            sessions: primary.sessions,
            sessionPage: primary.sessionPage,
            sessionTitlesSupported: primary.sessionTitlesSupported,
            openSession: primary.openSession,
            loadMoreSessions: primary.loadMoreSessions,
            renameSession: primary.renameSession,
            previewSession: primary.previewSession,
          },
        ]
      : []),
    ...slots.map((slot) => ({
      ...slot,
      ...(activity[slot.key] ?? {
        busy: true,
        dirty: false,
        ready: false,
        unassociated: false,
        sessions: [],
        sessionPage: {
          more: false,
          busy: false,
          failed: false,
          firstPageOnly: true,
        },
        sessionTitlesSupported: undefined,
        openSession: async () => undefined,
        loadMoreSessions: async () => undefined,
        renameSession: async () => false,
        previewSession: async () => undefined,
      }),
    })),
  ];
  async function selectDirectory(expected?: string) {
    const slot = decodeProject(await port.add(expected));
    if (expected && !sameProject(expected, slot.path))
      throw Error("workspace_invalid");
    if (slot.key === "main") {
      if (!primary.workspace || !sameProject(primary.workspace, slot.path))
        throw Error("workspace_invalid");
    } else setSlots(mergeProjects(slots, [slot], primary.workspace));
    return slot;
  }
  const startTree: StartTree = async (target, transfer) => {
    if (
      loading ||
      inFlight.current ||
      primary.workspaceSelecting ||
      pendingSession ||
      !primary.historyScope
    )
      return "treeBusy";
    const source = rows.find((row) => row.key === active);
    if (
      !source?.ready ||
      source.unassociated ||
      source.busy ||
      (transfer
        ? !transfer.current() || transfer.proposal.session !== source.selectedId
        : !!source.selectedId) ||
      sameProject(target.path, source.path)
    )
      return "treeBusy";
    inFlight.current = true;
    setPending(true);
    fail(undefined);
    try {
      const slot = await selectDirectory(target.path);
      if (slot.key === active) return "treeChanged";
      if (transfer && !transfer.current()) return "treeChanged";
      const outcome: TreeOutcome = await launch.prepare(
        slot.key,
        target,
        transfer,
      );
      if (outcome === "opened") {
        setVisit(undefined);
        goToInbox(undefined);
        activate(slot.key);
      }
      return outcome;
    } catch (e) {
      const code = e instanceof Error ? e.message : e;
      return code === "workspace_selection_cancelled"
        ? "cancelled"
        : code === "project_limit"
          ? "projectLimit"
          : code === "workspace_invalid"
            ? "treeChanged"
            : "treeFailed";
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };
  const change = async (key?: string, expected?: string) => {
    if (loading || inFlight.current || primary.workspaceSelecting) return;
    inFlight.current = true;
    setPending(true);
    fail(undefined);
    try {
      if (key) {
        const row = rows.find((p) => p.key === key);
        if (!row || key === "main" || row.busy || row.dirty) return;
        await port.close(key);
        setVisit((old) =>
          old?.target.key === key || old?.back?.key === key ? undefined : old,
        );
        setActivity((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        setPendingSession((prev) => (prev?.key === key ? undefined : prev));
        setSlots((prev) => prev.filter((p) => p.key !== key));
        activate((prev) => (prev === key ? "main" : prev));
        return;
      }
      if (!primary.historyScope) {
        await primary.selectWorkspace();
        return;
      }
      const slot = await selectDirectory(expected);
      activate(slot.key);
    } catch (e) {
      if (e !== "workspace_selection_cancelled")
        fail(
          e === "project_limit" ||
            (e instanceof Error && e.message === "project_limit")
            ? "projectLimit"
            : e === "runner_shutdown_incomplete"
              ? "runnerShutdownIncomplete"
              : "workspaceSelectionFailed",
        );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };
  useEffect(() => {
    if (!pendingSession || active !== pendingSession.key) return;
    const target = rows.find((row) => row.key === pendingSession.key);
    if (!target?.ready || target.busy) return;
    setPendingSession(undefined);
    if (
      target.selectedId === pendingSession.sessionId &&
      (pendingSession.threadId === undefined ||
        target.selectedThread === pendingSession.threadId)
    )
      return;
    void target.openSession(pendingSession.sessionId, pendingSession.threadId);
  }, [
    active,
    pendingSession,
    activity,
    primary.runnerState,
    primary.isBusy,
    primary.openSession,
  ]);
  const projects: ProjectNavigation = {
    active,
    runTarget,
    locateRun: (target) => {
      if (!target) return setRunTarget(undefined);
      if (
        loading ||
        inFlight.current ||
        primary.workspaceSelecting ||
        !resolveRun(
          target,
          rows.find((r) => r.key === target.key),
        )
      )
        return;
      setPendingSession(undefined);
      setVisit(undefined);
      goToInbox(undefined);
      setRunTarget(target);
      activate(target.key);
    },
    visit,
    setVisit,
    inboxTarget,
    goToInbox,
    rows,
    pending: loading || pending || primary.workspaceSelecting,
    failure,
    add: () => change(),
    withoutProject: async () => {
      if (
        loading ||
        inFlight.current ||
        primary.workspaceSelecting ||
        primary.isBusy ||
        rows.find((r) => r.key === "main")?.dirty
      )
        return;
      if (!primary.unassociated) {
        inFlight.current = true;
        setPending(true);
        try {
          if (!(await primary.startUnassociated())) {
            fail("workspaceSelectionFailed");
            return;
          }
        } finally {
          inFlight.current = false;
          setPending(false);
        }
      }
      setPendingSession(undefined);
      fail(undefined);
      activate("main");
    },
    startTree,
    openTree: (path) => change(undefined, path),
    activate: (key) => {
      if (
        !loading &&
        !inFlight.current &&
        !primary.workspaceSelecting &&
        rows.some((row) => row.key === key)
      ) {
        fail(undefined);
        activate(key);
      }
    },
    selectSession: (key, sessionId, threadId) => {
      if (
        !loading &&
        !inFlight.current &&
        !primary.workspaceSelecting &&
        rows.some((row) => row.key === key && !row.busy)
      ) {
        setPendingSession({ key, sessionId, threadId });
        activate(key);
      }
    },
    loadMoreSessions: (key) => {
      const row = rows.find((candidate) => candidate.key === key);
      if (row?.ready && !row.busy) void row.loadMoreSessions();
    },
    renameSession: (key, sessionId, title) => {
      const row = rows.find((candidate) => candidate.key === key);
      if (!row?.ready || row.busy || row.sessionTitlesSupported !== true)
        return Promise.resolve(false);
      return row.renameSession(sessionId, title);
    },
    close: change,
    dismiss: () => fail(undefined),
  };
  useNotices(
    projects,
    "main",
    primary.historyScope,
    primary.conversation,
    primaryInbox.live,
    primary.runnerState === "ready" && !primary.replaying,
    port.notices,
  );
  return (
    <>
      {active === "main" && render(primary, projects, primary.manageChannel)}
      {slots.map((slot) => (
        <ProjectController
          key={slot.key}
          slot={slot}
          port={port}
          report={report}
          arrival={
            launch.arrival?.key === slot.key ? launch.arrival : undefined
          }
          projects={projects}
          render={render}
          channels={primary.manageChannel}
        />
      ))}
    </>
  );
}
