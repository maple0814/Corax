import {
  isMessageQuery,
  type SessionCursor,
  type SessionSummary,
} from "@corax/protocol";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import {
  mergeMessageHits,
  type SearchState,
} from "../../app/message-search.js";
import { newestFirst } from "../../app/history-pages.js";
import { workspaceInfo, type Text } from "../../app/workbench.js";
import type { Destination } from "./visit.js";

export type Project = ProjectNavigation["rows"][number];
export type Batch = {
  titles: SessionSummary[];
  next?: SessionCursor;
  messages?: SearchState;
  failed?: boolean;
};
export type Action =
  | "studioterminal"
  | "studiolibrary"
  | "studiotasks"
  | "studioextensions"
  | "newConversation"
  | "addProject"
  | "globalFind"
  | "globalCommands"
  | "settings";
export type Choice = {
  group:
    | "studioFiles"
    | "studiolibrary"
    | "globalActions"
    | "projects"
    | "globalRecents"
    | "globalThreads"
    | "myMessageMatches";
  id: string;
  title: string;
  detail?: string;
  blocked?: boolean;
  target?: Destination;
  project?: string;
  action?: Action;
  product?: string;
  file?: string;
  setting?: import("../preferences/settings-catalog.js").SettingsHit;
};
export function matches(value: string, query: string) {
  return value
    .normalize("NFC")
    .toLowerCase()
    .includes(query.normalize("NFC").toLowerCase());
}
export async function searchProject(
  project: Project,
  query: string,
  previous?: Batch,
): Promise<Batch> {
  if (!project.ready || !project.lookup || !isMessageQuery(query))
    throw Error("history_unavailable");
  const [titles, messages] = await Promise.allSettled([
    project.library && (!previous || previous.next)
      ? project.library.list("recent", previous?.next)
      : undefined,
    !previous?.messages || previous.messages.before
      ? project.lookup(query, previous?.messages?.before)
      : undefined,
  ]);
  const batch = { ...previous, titles: previous?.titles ?? [], failed: false };
  if (titles.status === "fulfilled" && titles.value) {
    batch.titles = [
      ...batch.titles,
      ...titles.value.rows.filter((s) => s.title && matches(s.title, query)),
    ];
    batch.next = titles.value.next;
  } else if (titles.status === "rejected") batch.failed = true;
  if (messages.status === "fulfilled" && messages.value) {
    try {
      batch.messages = mergeMessageHits(
        project.path,
        messages.value,
        previous?.messages,
      );
    } catch {
      batch.failed = true;
    }
  } else if (messages.status === "rejected") batch.failed = true;
  return batch;
}
export function choices(
  t: Text,
  projects: Project[],
  query: string,
  pages: Map<string, Batch>,
  enabled: boolean,
  projectTools = enabled,
): Choice[] {
  const actions: Action[] = [
    "newConversation",
    "addProject",
    "globalFind",
    "globalCommands",
    "settings",
  ];
  if (enabled && projectTools)
    actions.push(
      "studioterminal",
      "studiolibrary",
      "studiotasks",
      "studioextensions",
    );
  const commands: Choice[] = actions
    .filter((a) => matches(t(a), query))
    .map((action) => ({
      group: "globalActions",
      action,
      id: action,
      title: t(action),
      blocked:
        !enabled &&
        (action === "newConversation" ||
          action === "globalFind" ||
          action === "globalCommands"),
    }));
  const folders: Choice[] = [];
  const threads: (Choice & { updatedAt: string })[] = [];
  const hits: Choice[] = [];
  for (const p of projects) {
    const name = p.unassociated
      ? t("unassociatedConversation")
      : workspaceInfo(p.path).name;
    const detail =
      !p.unassociated &&
      projects.some((q) => q !== p && workspaceInfo(q.path).name === name)
        ? p.path
        : name;
    if (!p.unassociated && matches(p.path, query))
      folders.push({
        group: "projects",
        project: p.key,
        id: `p:${p.key}`,
        title: name,
        detail: p.path,
      });
    const page = pages.get(p.key);
    const known = new Map(
      [...(page?.titles ?? []), ...p.sessions].map((s) => [s.id, s]),
    );
    const path = p.path,
      key = p.key;
    for (const s of known.values()) {
      const title =
        s.title ??
        ("importedTitle" in s && typeof s.importedTitle === "string"
          ? s.importedTitle
          : t("newThread"));
      if (s.marks?.archived || !matches(title, query)) continue;
      threads.push({
        group: query ? "globalThreads" : "globalRecents",
        id: JSON.stringify([p.key, s.id]),
        title,
        detail,
        updatedAt: s.updatedAt,
        blocked: !p.ready || p.busy || p.sessionPage.busy,
        target: { key, path, id: s.id, thread: s.threadId },
      });
    }
    for (const hit of page?.messages?.hits ?? []) {
      const knownRow = known.get(hit.id);
      if (
        knownRow &&
        (knownRow.marks?.archived || knownRow.threadId !== hit.threadId)
      )
        continue;
      hits.push({
        group: "myMessageMatches",
        id: JSON.stringify([key, hit.id, hit.seq]),
        title: hit.excerpt,
        detail: knownRow?.title ? `${detail} · ${knownRow.title}` : detail,
        blocked: !p.ready || p.busy || p.sessionPage.busy,
        target: { key, path, id: hit.id, thread: hit.threadId, seq: hit.seq },
      });
    }
  }
  threads.sort(newestFirst);
  return query
    ? [...folders, ...threads, ...hits, ...commands]
    : [...commands, ...threads.slice(0, 8), ...folders];
}
