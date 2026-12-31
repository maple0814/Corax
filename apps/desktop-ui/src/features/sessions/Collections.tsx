import { useEffect, useState, useRef } from "react";
import { Button } from "@base-ui/react/button";
import type { SessionCursor, SessionSummary } from "@corax/protocol";
import { Icon } from "../../components/Icon.js";
import { workspaceInfo, type Localized } from "../../app/workbench.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { Collection, Library } from "./library.js";

type Project = Pick<
  ProjectNavigation["rows"][number],
  "key" | "unassociated" | "path" | "ready" | "busy" | "library" | "sessions"
>;
type Props = Localized & {
  projects: Project[];
  open: (key: string, id: string, thread: string) => void;
  pending: boolean;
};
export function Collections({ projects, open, t, pending }: Props) {
  const [view, setView] = useState<Collection>();
  const available = projects.filter((p) => p.library);
  if (!available.length) return null;
  return (
    <div
      className="session-library"
      role="group"
      aria-label={t("sessionLibrary")}
    >
      <div className="library-choices">
        {(["favorites", "archived"] as const).map((key) => (
          <Button
            key={key}
            type="button"
            aria-expanded={view === key}
            data-shelf={key}
            onClick={() => setView((old) => (old === key ? undefined : key))}
          >
            <Icon name={key === "favorites" ? "star" : "archive"} size={15} />
            {t(`collection_${key}`)}
          </Button>
        ))}
      </div>
      {view &&
        available.map((p) => (
          <CollectionRows
            key={JSON.stringify([p.key, p.path, view])}
            t={t}
            project={p}
            library={p.library!}
            shelf={view}
            disabled={pending || p.busy || !p.ready}
            open={(row) => {
              setView(undefined);
              open(p.key, row.id, row.threadId);
            }}
          />
        ))}
    </div>
  );
}
function CollectionRows({
  project,
  library,
  shelf,
  disabled,
  t,
  open,
}: Localized & {
  project: Project;
  library: Library;
  shelf: Collection;
  disabled: boolean;
  open: (s: SessionSummary) => void;
}) {
  const [rows, setRows] = useState<SessionSummary[]>([]);
  const [cursor, more] = useState<SessionCursor>();
  const [pending, setPending] = useState(true);
  const [failed, fail] = useState(false);
  const epoch = useRef(0);
  async function load(before?: SessionCursor) {
    const request = ++epoch.current;
    setPending(true);
    fail(false);
    try {
      const page = await library.list(shelf, before);
      if (epoch.current !== request) return;
      setRows((prev) => [
        ...new Map(
          [...(before ? prev : []), ...page.rows].map((row) => [row.id, row]),
        ).values(),
      ]);
      more(page.next);
    } catch {
      if (epoch.current === request) fail(true);
    } finally {
      if (epoch.current === request) setPending(false);
    }
  }
  useEffect(() => {
    if (project.ready) void load();
    return () => {
      epoch.current++;
    };
  }, [library, project.ready, project.sessions, shelf]);
  async function remove(row: SessionSummary) {
    const request = ++epoch.current;
    setPending(true);
    fail(false);
    try {
      await library.change(
        row,
        shelf === "archived" ? "restore" : "unfavorite",
      );
      if (request === epoch.current)
        setRows((prev) => prev.filter((s) => s.id !== row.id));
    } catch {
      if (request === epoch.current) fail(true);
    } finally {
      if (request === epoch.current) setPending(false);
    }
  }
  return (
    <section className="library-list">
      <strong title={project.unassociated ? undefined : project.path}>
        {project.unassociated
          ? t("unassociatedConversation")
          : workspaceInfo(project.path).name}
      </strong>
      {rows.map((row) => {
        const item =
          project.sessions.find(
            (s) => s.id === row.id && s.threadId === row.threadId,
          ) ?? row;
        const title = item.title ?? t("newThread");
        const archived = shelf === "archived";
        const action = t(archived ? "session_restore" : "session_unfavorite");
        return (
          <div key={row.id} className="library-item">
            {archived ? (
              <span title={title}>{title}</span>
            ) : (
              <Button
                type="button"
                disabled={disabled || pending}
                title={title}
                onClick={() => open(item)}
              >
                {title}
              </Button>
            )}
            <Button
              type="button"
              className="icon-button"
              data-favorite={!archived}
              aria-label={`${action}: ${title}`}
              title={action}
              disabled={disabled || pending}
              onClick={() => void remove(item)}
            >
              <Icon name={archived ? "reconnect" : "star"} size={15} />
            </Button>
          </div>
        );
      })}
      {failed ? (
        <div role="alert">
          {t("collectionError")}{" "}
          <Button onClick={() => void load()}>{t("collectionRetry")}</Button>
        </div>
      ) : pending ? (
        <small role="status">{t("loadingSessions")}</small>
      ) : cursor ? (
        <Button className="library-more" onClick={() => void load(cursor)}>
          {t("collectionMore")}
        </Button>
      ) : (
        !rows.length && <small>{t("collectionEmpty")}</small>
      )}
    </section>
  );
}
