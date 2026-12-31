import { useState } from "react";
import { Button } from "@base-ui/react/button";
import { anchorKey } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import { canVisit, currentLocation, visit } from "../global-search/visit.js";
import { Icon } from "../../components/Icon.js";
import type { Bookmarks } from "./use-bookmarks.js";
import "./bookmarks.css";
export function MessageShelf({
  t,
  projects,
  api,
  c,
  onChoose,
}: Localized & {
  projects: ProjectNavigation;
  api: Bookmarks;
  c: ConversationUiState;
  onChoose?: () => void;
}) {
  const [open, toggle] = useState(false);
  const [count, show] = useState(8);
  const row = projects.rows.find((r) => r.key === projects.active);
  if (!row) return null;
  return (
    <div className="message-shelf" aria-busy={api.busy}>
      <Button
        className="message-shelf-toggle"
        aria-expanded={open}
        onClick={() => {
          toggle(!open);
          show(8);
          if (!open) api.refresh();
        }}
      >
        <Icon name="star" size={15} />
        <strong>{t("bookmarkTitle")}</strong>
        {api.items.length > 0 && <small>{api.items.length}</small>}
        <Icon name={open ? "chevron" : "right"} size={14} />
      </Button>
      {api.error && (
        <Button
          className="shelf-error"
          disabled={api.busy}
          onClick={api.refresh}
        >
          <span role="status">{t(api.error)}</span>
        </Button>
      )}
      {open && (
        <div
          className="message-shelf-list"
          role="group"
          aria-label={t("bookmarkTitle")}
        >
          {!api.items.length && !api.error && (
            <small role="status">
              {t(api.busy ? "inboxLoading" : "bookmarkEmpty")}
            </small>
          )}
          {api.items
            .slice(0, count)
            .map(({ anchor: a, role, preview, archived }) => {
              const target = {
                key: row.key,
                path: row.path,
                id: a.group,
                thread: a.thread,
                seq: a.seq,
                sourceMessage: a.message,
                bookmark: true as const,
              };
              const title = row.sessions.find(
                (s) => s.id === a.group && s.threadId === a.thread,
              )?.title;
              return (
                <div className="message-shelf-row" key={anchorKey(a)}>
                  <Button
                    className="shelf-jump"
                    title={archived ? t("bookmarkArchived") : preview}
                    disabled={archived || !canVisit(projects, target)}
                    onClick={() => {
                      const back = currentLocation(projects, c);
                      onChoose?.();
                      projects.goToInbox?.();
                      visit(projects, target, back);
                    }}
                  >
                    <span dir="auto">{preview}</span>
                    <small>
                      {t(role === "user" ? "you" : "assistantReply")}
                      {archived
                        ? ` · ${t("bookmarkArchived")}`
                        : title
                          ? ` · ${title}`
                          : ""}
                    </small>
                  </Button>
                  <Button
                    className="icon-button"
                    title={t("bookmarkRemove")}
                    aria-label={t("bookmarkRemove")}
                    disabled={api.busy}
                    onClick={() => api.remove(a)}
                  >
                    <Icon name="close" size={14} />
                  </Button>
                </div>
              );
            })}
          {api.items.length > count && (
            <Button className="shelf-more" onClick={() => show(count + 8)}>
              {t("bookmarkMore")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
