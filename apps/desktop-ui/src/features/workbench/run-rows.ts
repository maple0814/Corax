import { remoteAgent, type SessionSummary } from "@corax/protocol";
import { sameProject } from "../../runner/workspace.js";
import type { Instance } from "./agent-projection.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import { priority } from "../inbox/items.js";
function historicalInstances(row: Project) {
  return (row.sessions ?? []).flatMap((session) => {
    const run = session.boardRun;
    if (
      !run ||
      session.marks?.archived ||
      session.id === row.selectedId ||
      !sameProject(session.workspace, row.path)
    )
      return [];
    const { firstSeq, main, model, stationName, start, updated, turn, state } =
      run;
    const api = main !== "codex";
    const connectionId = main.slice(7, 43);
    const instance: Instance = {
      key: "main:" + turn,
      role: "main",
      firstSeq,
      turn,
      model: model ?? undefined,
      api,
      start,
      updated,
      state,
      end: state === "unknown" ? undefined : updated,
      ...(api
        ? {
            connectionId,
            recipient: {
              source: "api" as const,
              firstSeq,
              model: model!,
              connectionId,
              agent: remoteAgent(main),
              stationName,
            },
          }
        : model
          ? { recipient: { source: "native" as const, model, firstSeq } }
          : {}),
    };
    return [{ session, instance }];
  });
}
export function runRows(projects: ProjectNavigation, all: boolean) {
  return projects.rows
    .filter((row) => all || row.key === projects.active)
    .flatMap((row) => {
      const items = [
        ...(row.inbox?.live ?? []),
        ...(row.inbox?.items ?? []),
      ].filter((item) => priority[item.kind] < 3);
      const lastMain = (row.instances ?? [])
        .filter((item) => item.role === "main")
        .sort((a, b) => (b.firstSeq ?? 0) - (a.firstSeq ?? 0))[0];
      const visible = (row.instances ?? []).map(
        (instance): { instance: Instance; session?: SessionSummary } => ({
          instance,
        }),
      );
      return [...visible, ...historicalInstances(row)].map(
        ({ instance, session }) => {
          const action = items.find(
            (item) =>
              item.id === (session?.id ?? row.selectedId) &&
              item.thread === (session?.threadId ?? row.selectedThread) &&
              instance.role === "main" &&
              (item.turn
                ? item.turn === instance.turn
                : !!session || instance === lastMain),
          );
          const status =
            !row.ready ||
            instance.reconciliationRequired ||
            (instance.state === "unknown" && !session)
              ? "unknown"
              : action
                ? "pending"
                : instance.state === "unknown"
                  ? "unknown"
                  : instance.end
                    ? "ended"
                    : "running";
          return { row, instance, session, status, action };
        },
      );
    })
    .sort(
      (a, b) =>
        Number(b.status === "pending") - Number(a.status === "pending") ||
        Date.parse(b.instance.updated) - Date.parse(a.instance.updated),
    );
}

type Project = ProjectNavigation["rows"][number];
export type RunTarget = {
  key: string;
  path: string;
  session: string;
  thread: string;
  instance: string;
  firstSeq: number;
};
export function runTarget(row: Project, item: Instance): RunTarget | undefined {
  if (
    !row.ready ||
    !row.selectedId ||
    !row.selectedThread ||
    !item.firstSeq ||
    !Number.isSafeInteger(item.firstSeq) ||
    item.firstSeq < 1 ||
    !row.instances?.includes(item)
  )
    return;
  return {
    key: row.key,
    path: row.path,
    session: row.selectedId,
    thread: row.selectedThread,
    instance: item.key,
    firstSeq: item.firstSeq,
  };
}
export function resolveRun(target: RunTarget, row: Project | undefined) {
  if (
    !row?.ready ||
    row.key !== target.key ||
    row.path !== target.path ||
    row.selectedId !== target.session ||
    row.selectedThread !== target.thread
  )
    return;
  const matches = row.instances?.filter((item) => item.key === target.instance);
  if (matches?.length === 1 && matches[0].firstSeq === target.firstSeq)
    return matches[0];
}

// Compare only creation receipts from distinct registered checkouts of the same repository.
export function differentOutputs(rows: ReturnType<typeof runRows>) {
  const files = new Map<
    string,
    { instance: Instance; path: string; digest: string; tree: string }[]
  >();
  const differences = new Map<Instance, Set<string>>();
  for (const { instance } of rows) {
    const tree = instance.worktree;
    if (!tree) continue;
    for (const fact of instance.files ?? []) {
      if (fact.state !== "created" || !fact.file || !fact.sha256) continue;
      const key = JSON.stringify([tree.repository, fact.file.normalize("NFC")]);
      const entries = files.get(key) ?? [];
      entries.push({
        instance,
        path: fact.file,
        digest: fact.sha256,
        tree: tree.identity,
      });
      files.set(key, entries);
    }
  }
  for (const group of files.values())
    for (const entry of group) {
      if (
        !group.some(
          (other) => other.tree !== entry.tree && other.digest !== entry.digest,
        )
      )
        continue;
      const paths = differences.get(entry.instance) ?? new Set<string>();
      paths.add(entry.path);
      differences.set(entry.instance, paths);
    }
  return differences;
}
