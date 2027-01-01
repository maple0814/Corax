import { Button } from "@base-ui/react/button";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import { workspaceInfo, type Localized } from "../../app/workbench.js";
import { openItem } from "../inbox/navigate.js";
import { runRows, runTarget, differentOutputs } from "./run-rows.js";
import { instanceStatus, instanceModel } from "./instance-label.js";

const filters = ["all", "pending", "running", "ended", "unknown"] as const;
export function RunBoard({
  projects,
  t,
  view,
  change,
  selected,
}: Localized & {
  projects: ProjectNavigation;
  view: { all: boolean; filter: string };
  change: (view: { all: boolean; filter: string }) => void;
  selected?: string;
}) {
  const { all, filter } = view;
  const instances = runRows(projects, all);
  const more = projects.rows.filter(
    (p) =>
      (all || p.key === projects.active) &&
      p.ready &&
      (p.sessionPage?.more || p.sessionPage?.failed),
  );
  const differences = all ? differentOutputs(instances) : undefined;
  const otherConversations = !all && filter === "all";
  const rows = instances.filter((row) =>
    otherConversations
      ? !!row.session
      : filter === "all" || row.status === filter,
  );
  return (
    <div className="run-board">
      <div className="board-filters">
        <Dropdown
          label={t("boardProject")}
          value={all ? "all" : "current"}
          options={[
            { value: "current", label: t("boardCurrent") },
            { value: "all", label: t("boardProjects") },
          ]}
          onChange={(v) => change({ ...view, all: v === "all" })}
        />
        <Dropdown
          label={t("boardState")}
          value={filter}
          options={filters.map((value) => ({
            value,
            label: t(`board_${value}`),
          }))}
          onChange={(value) => change({ ...view, filter: value })}
        />
      </div>
      {all &&
        projects.rows
          .filter((p) => !p.ready)
          .map((p) => (
            <small role="status" key={p.key}>
              {p.unassociated ? t("unassociatedConversation") : p.path} ·{" "}
              {t("boardOffline")}
            </small>
          ))}
      {(!otherConversations || !!rows.length || !!more.length) && (
        <div className="board-rows">
          {otherConversations && <small>{t("boardOtherConversations")}</small>}
          {!otherConversations && !rows.length && (
            <small role="status">{t("boardEmpty")}</small>
          )}
          {rows.map(({ row, instance, action, session }) => {
            const target = runTarget(row, instance);
            const paths = differences?.get(instance);
            const title =
              (session
                ? session.title
                : row.sessions.find(
                    (s) =>
                      s.id === row.selectedId &&
                      s.threadId === row.selectedThread,
                  )?.title) ?? t("newThread");
            const name = workspaceInfo(row.path).name;
            const project = row.unassociated
              ? t("unassociatedConversation")
              : projects.rows.some(
                    (p) =>
                      p.key !== row.key && workspaceInfo(p.path).name === name,
                  )
                ? row.path
                : name;
            return (
              <Button
                key={JSON.stringify([
                  row.key,
                  session?.id ?? row.selectedId,
                  session?.threadId ?? row.selectedThread,
                  instance.firstSeq,
                  instance.key,
                ])}
                type="button"
                disabled={
                  projects.pending ||
                  !row.ready ||
                  (session
                    ? row.busy || row.sessionPage.busy
                    : !action && (!target || !projects.locateRun))
                }
                aria-pressed={
                  !session &&
                  projects.active === row.key &&
                  selected === instance.key
                }
                onClick={() =>
                  action
                    ? openItem(projects, row, action)
                    : session
                      ? projects.selectSession(
                          row.key,
                          session.id,
                          session.threadId,
                        )
                      : projects.locateRun?.(target)
                }
              >
                <small>
                  <bdi>{project}</bdi> · <bdi>{title}</bdi>
                </small>
                {instance.worktree && (
                  <small>
                    <bdi>{instance.worktree.branch}</bdi> ·{" "}
                    {instance.worktree.head.slice(0, 12)}
                  </small>
                )}
                <strong>
                  {t(`instance_${instance.role}`)} ·{" "}
                  <bdi>
                    {session && !instance.api && !instance.model
                      ? t("codex")
                      : instanceModel(instance, row.instances)}
                  </bdi>
                </strong>
                {paths && (
                  <small>
                    {t("treeDifferentResults")} ·{" "}
                    <bdi>{[...paths].join(", ")}</bdi>
                  </small>
                )}
                <small>
                  {action && row.ready
                    ? t(`inbox_${action.kind}`)
                    : instanceStatus(t, instance, row.ready)}{" "}
                  ·{" "}
                  <time dateTime={instance.updated}>
                    {new Date(instance.updated).toLocaleString()}
                  </time>
                </small>
              </Button>
            );
          })}
          {more.map((p) => (
            <Button
              key={p.key}
              type="button"
              disabled={projects.pending || p.busy || p.sessionPage.busy}
              onClick={() => projects.loadMoreSessions(p.key)}
            >
              {t(p.sessionPage.failed ? "collectionRetry" : "collectionMore")} ·{" "}
              <bdi>
                {p.unassociated ? t("unassociatedConversation") : p.path}
              </bdi>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
