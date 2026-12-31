import { useState } from "react";
import { Button } from "@base-ui/react/button";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import { workspaceInfo, type Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { priority } from "./items.js";
import "./inbox.css";

import { blocked, openItem } from "./navigate.js";
export function Inbox({
  projects,
  t,
  onChoose,
  dueTasks,
}: Localized & {
  projects: ProjectNavigation;
  dueTasks?: { count: number; open: () => void };
  onChoose: () => void;
}) {
  const [open, toggle] = useState(false);
  const rows = projects.rows;
  if (!rows.length) return null;
  const partial = rows.some((p) => !p.ready || p.inbox?.failed);
  const busy = rows.some((p) => p.inbox?.busy);
  const total = rows.reduce(
    (n, row) => n + (row.ready ? (row.inbox?.total ?? 0) : 0),
    dueTasks?.count ?? 0,
  );
  const list = rows
    .flatMap((row) =>
      row.ready && row.inbox
        ? [...row.inbox.live, ...row.inbox.items].map((item) => ({ row, item }))
        : [],
    )
    .sort((a, b) => priority[a.item.kind] - priority[b.item.kind]);
  return (
    <div className="inbox">
      <Button
        type="button"
        className="inbox-toggle"
        aria-busy={busy}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <Icon name="layers" size={16} />
        <strong>{t("inboxTitle")}</strong>
        {(partial || total > 0) && (
          <span
            className="inbox-count"
            title={partial ? t("inboxPartial") : undefined}
          >
            {partial ? (total ? `${total}+` : "…") : total}
          </span>
        )}
        <Icon name={open ? "chevron" : "right"} size={14} />
      </Button>
      {open && (
        <div className="inbox-list" role="group" aria-label={t("inboxTitle")}>
          {list.map(({ row, item }) => {
            const title =
              row.sessions.find(
                (s) => s.id === item.id && s.threadId === item.thread,
              )?.title ??
              item.title ??
              t("newThread");
            const name = row.unassociated
              ? t("unassociatedConversation")
              : workspaceInfo(row.path).name;
            const label =
              !row.unassociated &&
              rows.some(
                (other) =>
                  other.key !== row.key &&
                  workspaceInfo(other.path).name === name,
              )
                ? row.path
                : name;
            const reason = t(`inbox_${item.kind}`);
            return (
              <Button
                type="button"
                key={JSON.stringify([
                  row.key,
                  item.id,
                  item.thread,
                  item.kind,
                  item.turn,
                  item.ref,
                ])}
                className="inbox-entry"
                data-kind={item.kind}
                disabled={projects.pending || blocked(row, item)}
                title={
                  blocked(row, item)
                    ? t("inboxBusy")
                    : `${row.unassociated ? name : row.path} · ${title}`
                }
                onClick={() =>
                  openItem(projects, row, item, () => {
                    toggle(false);
                    onChoose();
                  })
                }
              >
                <Icon
                  name={
                    item.kind === "approval"
                      ? "shield"
                      : item.kind === "input"
                        ? "compose"
                        : item.kind === "review"
                          ? "layers"
                          : item.kind === "unread"
                            ? "down"
                            : "activity"
                  }
                  size={15}
                />
                <span>
                  <strong dir="auto">{title}</strong>
                  <small>
                    <b>{reason}</b>
                    <span>{label}</span>
                  </small>
                </span>
              </Button>
            );
          })}
          {dueTasks && (
            <Button
              className="inbox-entry"
              disabled={projects.pending}
              onClick={() => {
                toggle(false);
                onChoose();
                dueTasks.open();
              }}
            >
              <Icon name="activity" size={15} />
              <span>
                <strong>
                  {t("studiotasks")} · {dueTasks.count}
                </strong>
                <small>
                  {t("studioWaiting")} ·{" "}
                  {
                    workspaceInfo(
                      rows.find((r) => r.key === projects.active)?.path ?? "",
                    ).name
                  }
                </small>
              </span>
            </Button>
          )}
          {!list.length && !partial && !dueTasks && (
            <small role="status">
              {t(busy ? "inboxLoading" : "inboxEmpty")}
            </small>
          )}
          {partial && <small role="status">{t("inboxPartial")}</small>}
          {rows.map((p) =>
            p.ready && p.inbox && (p.inbox.more || p.inbox.failed) ? (
              <Button
                className="inbox-more"
                key={p.key}
                type="button"
                disabled={p.inbox.busy}
                onClick={p.inbox.load}
              >
                {t(p.inbox.failed ? "inboxRetry" : "inboxMore")} ·{" "}
                {p.unassociated
                  ? t("unassociatedConversation")
                  : workspaceInfo(p.path).name}
              </Button>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
