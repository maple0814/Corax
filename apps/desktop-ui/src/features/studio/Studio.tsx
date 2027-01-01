import { useEffect, useState, useRef } from "react";
import { Button } from "@base-ui/react/button";
import { Icon } from "../../components/Icon.js";
import { isMaterials, type TaskType } from "@corax/protocol";
import type { useRunnerConversation } from "../../app/use-conversation.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { Localized, Text } from "../../app/workbench.js";
import { canVisit, currentLocation, visit } from "../global-search/visit.js";
import { pages, type StudioProps, type Target } from "./types.js";
import { Library } from "./Library.js";
import { Terminal } from "./Terminal.js";
import { Transfer } from "./Transfer.js";
import { Insights } from "./Insights.js";
import { Tasks } from "./Tasks.js";
import "./studio.css";
export function useStudio(
  api: ReturnType<typeof useRunnerConversation>,
  preferences: import("../preferences/model.js").GeneralPreferences,
  update: import("../preferences/use-preferences.js").PreferenceUpdates["general"],
) {
  const [view, set] = useState<{
    target: Target;
    owner: typeof api.workspaceDesk;
    group?: string;
  }>();

  const active =
    view?.owner === api.workspaceDesk &&
    view.group === api.conversation.sessionId &&
    api.runnerState === "ready"
      ? view.target
      : undefined;
  const [notice, signal] = useState<{
    owner: typeof api.workspaceDesk;
    count: number;
  }>();
  const [version, invalidate] = useState(0);
  useEffect(() => {
    if (!api.workspace || api.runnerState !== "ready") return;
    let live = true,
      timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const r = await api.workspaceDesk({ kind: "schedules" });
        if (!live) return;
        const reminders = r.items.filter(
          (i) => !i.paused && i.task !== "changes",
        );
        const count = reminders.filter(
          (i) => i.history[0]?.state === "waiting",
        ).length;
        signal(count ? { owner: api.workspaceDesk, count } : undefined);
        if (!reminders.length) return;
      } catch {
        if (!live) return;
      }
      timer = setTimeout(refresh, 30000);
    }
    void refresh();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api.workspaceDesk, api.workspace, api.runnerState, version]);
  const count =
    notice?.owner === api.workspaceDesk && api.runnerState === "ready"
      ? notice.count
      : 0;
  return {
    editor: preferences.editor,
    setEditor: (editor: typeof preferences.editor) => update({ editor }),
    preferences,
    update,
    active,
    due: count > 0,
    count,
    refreshTasks: () => invalidate((x) => x + 1),
    open: (target?: Target) =>
      set(
        target
          ? {
              target,
              owner: api.workspaceDesk,
              group: api.conversation.sessionId,
            }
          : undefined,
      ),
  };
}
export function Studio({
  t,
  api,
  projects,
  control,
  target,
  review,
  manage,
}: Localized & {
  api: ReturnType<typeof useRunnerConversation>;
  projects: ProjectNavigation;
  control: ReturnType<typeof useStudio>;
  target: Target;
  review: () => void;
  manage: StudioProps["manage"];
}) {
  const [error, fail] = useState<Parameters<Text>[0]>(),
    [epoch, bump] = useState(0);
  const { open, editor, setEditor } = control;
  const { conversation: c, materials } = api;
  const body = useRef<HTMLElement>(null);
  const bottom = target.page === "terminal";
  function draft(text: string) {
    api.setDraft((s) => (s ? s + "\n" + text : text));
    open();
  }
  function launch(task: TaskType) {
    if (task === "changes") {
      open();
      review();
    } else if (task === "docs") draft(t("studiodocs"));
    else
      open({
        page: "terminal",
        command: task === "test" ? "pnpm test" : `pnpm run ${task}`,
      });
  }
  const selected = api.mainAgent.selected;
  const recipient =
    api.catalog.find(
      (m) =>
        m.id ===
        (selected === "codex"
          ? (api.modelSelection?.id ?? api.threadModel?.id)
          : selected),
    )?.name ?? selected;
  const props: StudioProps = {
    t,
    root: api.workspace!,
    call: api.workspaceDesk,
    extension: api.extension,
    conversation: c,
    memory: api.memory,
    existing: materials.items,
    busy: api.isBusy || api.workspaceSelecting,
    recipient: recipient ?? "",
    controls: control,
    selected,
    models: api.catalog,
    profiles: [
      api.profile,
      api.claudeProfile ??
        api.providers?.providers.find((p) => p.routing?.claudeProfile)?.routing
          ?.claudeProfile,
      api.geminiProfile ??
        api.providers?.providers.find((p) => p.routing?.geminiProfile)?.routing
          ?.geminiProfile,
    ],
    providers: api.providers,
    editor,
    setEditor,
    target,
    open,
    fail,
    launch,
    review: () => {
      open();
      review();
    },
    manage: (page) => {
      open();
      manage(page);
    },
    draft,
    attach(text, prompt) {
      const item = {
        kind: "message" as const,
        version: 1 as const,
        label: t(`studio${target.page}`),
        text,
      };
      if (materials.canAdd === false) return fail("materialDraftLimit");
      if (!isMaterials([...materials.items, item])) return fail("studioLimit");
      materials.add([item]);
      if (prompt) draft(prompt);
      else open();
    },
    visit(a) {
      const row = projects.rows.find((r) => r.key === projects.active);
      if (!row) return fail("studioFailure");
      const to = {
        key: row.key,
        path: row.path,
        id: a.group,
        thread: a.thread,
        seq: a.seq,
        sourceMessage: a.message,
        bookmark: true as const,
      };
      if (!canVisit(projects, to)) return fail("studioFailure");
      open();
      visit(projects, to, currentLocation(projects, c));
    },
  };
  return (
    <aside
      ref={body}
      className={"studio " + (bottom ? "studio-bottom" : "studio-side")}
      aria-label={t("studioTools")}
    >
      <header>
        <nav>
          {pages.map((page) => (
            <Button
              aria-pressed={page === target.page}
              key={page}
              onClick={() => open({ page })}
            >
              {t(`studio${page}`)}
            </Button>
          ))}
        </nav>
        <Button
          aria-label={t("studioRefresh")}
          onClick={() => {
            fail(undefined);
            bump((n) => n + 1);
          }}
        >
          <Icon name="reconnect" size={14} />
        </Button>
        <Button aria-label={t("close")} onClick={() => open()}>
          <Icon name="close" size={15} />
        </Button>
      </header>
      <div className="studio-body" key={epoch}>
        {error && <p role="alert">{t(error)}</p>}
        {bottom ? (
          <Terminal {...props} />
        ) : target.page === "library" ? (
          <Library {...props} />
        ) : target.page === "transfer" ? (
          <Transfer {...props} />
        ) : target.page === "tasks" ? (
          <Tasks {...props} />
        ) : (
          <Insights {...props} />
        )}
      </div>
      <Button
        aria-label={t("studioDock")}
        className="studio-grip"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!body.current || !e.currentTarget.hasPointerCapture(e.pointerId))
            return;
          const rect = body.current.getBoundingClientRect();
          if (bottom)
            body.current.style.height =
              Math.max(150, rect.bottom - e.clientY) + "px";
          else
            body.current.style.width =
              Math.max(300, rect.right - e.clientX) + "px";
        }}
        onKeyDown={(e) => {
          const el = body.current;
          if (
            !el ||
            !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
          )
            return;
          e.preventDefault();
          const step = ["ArrowLeft", "ArrowUp"].includes(e.key) ? 24 : -24;
          if (bottom)
            el.style.height = Math.max(150, el.offsetHeight + step) + "px";
          else el.style.width = Math.max(300, el.offsetWidth + step) + "px";
        }}
      />
    </aside>
  );
}
