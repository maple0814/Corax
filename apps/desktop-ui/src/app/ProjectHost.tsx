import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { decodeProject, type OpenProject } from "../runner/workspace.js";
import { useConversation } from "./use-conversation.js";
import type { TranslationKey } from "../i18n/index.js";

type Api = ReturnType<typeof useConversation>;
type Row = OpenProject & { busy: boolean; dirty: boolean };
export type ProjectNavigation = {
  active: string;
  rows: Row[];
  pending: boolean;
  failure?: TranslationKey;
  add: () => Promise<void>;
  activate: (key: string) => void;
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
  projects,
  render,
  channels,
  report,
}: {
  slot: OpenProject;
  projects: ProjectNavigation;
  render: Render;
  channels: Api["manageChannel"];
  report: (key: string, busy: boolean, dirty: boolean) => void;
}) {
  const api = useConversation(slot);
  const visible = projects.active === slot.key;
  const dirty = !!api.draft;
  useEffect(
    () => report(slot.key, api.isBusy, dirty),
    [slot.key, api.isBusy, dirty, report],
  );
  return visible ? render(api, projects, channels) : null;
}
export function ProjectHost({ render }: { render: Render }) {
  const primary = useConversation();
  const [slots, setSlots] = useState<OpenProject[]>([]);
  const [activity, setActivity] = useState<
    Record<string, { busy: boolean; dirty: boolean }>
  >({});
  const [active, activate] = useState("main");
  const [pending, setPending] = useState(false);
  const [failure, fail] = useState<TranslationKey>();
  const inFlight = useRef(false);
  const report = useCallback(
    (key: string, busy: boolean, dirty: boolean) =>
      setActivity((prev) => ({ ...prev, [key]: { busy, dirty } })),
    [],
  );
  useEffect(() => {
    let current = true;
    void invoke<unknown>("open_projects")
      .then((value) => {
        if (!current || !Array.isArray(value) || value.length > 7) return;
        const list = value.map(decodeProject);
        if (
          list.some((p) => p.key === "main") ||
          new Set(list.map((p) => p.key)).size !== list.length
        )
          throw Error("workspace_invalid");
        setSlots((prev) => [
          ...prev,
          ...list.filter((p) => !prev.some((q) => q.key === p.key)),
        ]);
      })
      .catch(() => {
        if (current && "__TAURI_INTERNALS__" in window)
          fail("workspaceSelectionFailed");
      });
    return () => {
      current = false;
    };
  }, []);
  const rows: Row[] = [
    ...(primary.workspace
      ? [
          {
            key: "main",
            path: primary.workspace,
            busy: primary.isBusy,
            dirty: !!primary.draft,
          },
        ]
      : []),
    ...slots.map((slot) => ({
      ...slot,
      ...(activity[slot.key] ?? { busy: true, dirty: false }),
    })),
  ];
  const change = async (key?: string) => {
    if (inFlight.current || primary.workspaceSelecting) return;
    inFlight.current = true;
    setPending(true);
    fail(undefined);
    try {
      if (key) {
        const row = rows.find((p) => p.key === key);
        if (!row || key === "main" || row.busy || row.dirty) return;
        await invoke("close_project", { key });
        setSlots((prev) => prev.filter((p) => p.key !== key));
        activate((prev) => (prev === key ? "main" : prev));
        return;
      }
      if (!primary.workspace) {
        await primary.selectWorkspace();
        return;
      }
      const slot = decodeProject(await invoke<unknown>("add_project"));
      if (slot.key !== "main")
        setSlots((prev) =>
          prev.some((p) => p.key === slot.key) ? prev : [...prev, slot],
        );
      activate(slot.key);
    } catch (e) {
      if (e !== "workspace_selection_cancelled")
        fail(
          e === "project_limit"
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
  const projects: ProjectNavigation = {
    active,
    rows,
    pending: pending || primary.workspaceSelecting,
    failure,
    add: () => change(),
    activate: (key) => {
      if (!inFlight.current && !primary.workspaceSelecting) {
        fail(undefined);
        activate(key);
      }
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
          report={report}
          projects={projects}
          render={render}
          channels={primary.manageChannel}
        />
      ))}
    </>
  );
}
