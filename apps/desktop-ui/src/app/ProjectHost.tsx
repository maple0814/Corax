import {
  useCallback,
  useEffect,
  useRef,
  useMemo,
  useLayoutEffect,
  useState,
  type ReactElement,
} from "react";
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
  list: () => Promise<unknown>;
  add: () => Promise<unknown>;
  close: (key: string) => Promise<void>;
  client: (slot?: OpenProject) => CoraxRunnerClient;
};
const desktop: ProjectPort = {
  list: () => invoke("open_projects"),
  add: () => invoke("add_project"),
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
  busy: boolean;
  dirty: boolean;
  ready: boolean;
};
type Row = OpenProject & ProjectRuntime;
export type ProjectNavigation = {
  active: string;
  rows: Row[];
  pending: boolean;
  failure?: TranslationKey;
  add: () => Promise<void>;
  activate: (key: string) => void;
  selectSession: (key: string, sessionId: string) => void;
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
}: {
  slot: OpenProject;
  port: ProjectPort;
  projects: ProjectNavigation;
  render: Render;
  channels: Api["manageChannel"];
  report: (key: string, runtime: ProjectRuntime) => void;
}) {
  const api = useProject(port, slot);
  const visible = projects.active === slot.key;
  const dirty = !!api.draft;
  const page = api.sessionPage;
  useLayoutEffect(
    () =>
      report(slot.key, {
        busy: api.isBusy,
        dirty,
        ready: api.runnerState === "ready",
        sessions: api.sessions,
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
  const [loading, setLoading] = useState(true);
  const [slots, setSlots] = useState<OpenProject[]>([]);
  const [activity, setActivity] = useState<Record<string, ProjectRuntime>>({});
  const [active, activate] = useState("main");
  const [pendingSession, setPendingSession] = useState<
    { key: string; sessionId: string } | undefined
  >();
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
    ...(primary.workspace
      ? [
          {
            key: "main",
            path: primary.workspace,
            busy: primary.isBusy,
            dirty: !!primary.draft,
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
  const change = async (key?: string) => {
    if (loading || inFlight.current || primary.workspaceSelecting) return;
    inFlight.current = true;
    setPending(true);
    fail(undefined);
    try {
      if (key) {
        const row = rows.find((p) => p.key === key);
        if (!row || key === "main" || row.busy || row.dirty) return;
        await port.close(key);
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
      if (!primary.workspace) {
        await primary.selectWorkspace();
        return;
      }
      const slot = decodeProject(await port.add());
      if (slot.key === "main") {
        if (!sameProject(primary.workspace, slot.path))
          throw Error("workspace_invalid");
      } else setSlots(mergeProjects(slots, [slot], primary.workspace));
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
    void target.openSession(pendingSession.sessionId);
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
    rows,
    pending: loading || pending || primary.workspaceSelecting,
    failure,
    add: () => change(),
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
    selectSession: (key, sessionId) => {
      if (
        !loading &&
        !inFlight.current &&
        !primary.workspaceSelecting &&
        rows.some((row) => row.key === key && !row.busy)
      ) {
        setPendingSession({ key, sessionId });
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
  return (
    <>
      {active === "main" && render(primary, projects, primary.manageChannel)}
      {slots.map((slot) => (
        <ProjectController
          key={slot.key}
          slot={slot}
          port={port}
          report={report}
          projects={projects}
          render={render}
          channels={primary.manageChannel}
        />
      ))}
    </>
  );
}
