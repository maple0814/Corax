import type { SessionSummary } from "@corax/protocol";
import type { Text } from "./workbench.js";
import { sameProject } from "../runner/workspace.js";

export type SessionRow = SessionSummary & {
  number: number;
  importedTitle?: string;
};

function matches(a: SessionSummary, b: SessionSummary) {
  return (
    a.id === b.id &&
    a.threadId === b.threadId &&
    a.createdAt === b.createdAt &&
    sameProject(a.workspace, b.workspace)
  );
}

// Use only the previous verified list from this Runner. The order of the
// latest result changes after every turn and is not a conversation ID.
export function sessionRows(
  previous: SessionRow[],
  list: SessionSummary[],
): SessionRow[] {
  const byId = new Map(previous.map((row) => [row.id, row]));
  const retained = list.map((session) => {
    const row = byId.get(session.id);
    return row && matches(row, session) ? row : undefined;
  });
  const used = new Set(retained.map((row) => row?.number));
  let next = 1;
  return list.map((session, i) => {
    const prior = retained[i];
    const known = byId.has(session.id);
    while (used.has(next)) next++;
    return {
      ...session,
      number: prior?.number ?? next++,
      title: known
        ? prior
          ? (session.title ?? prior.title)
          : undefined
        : session.title,
      importedTitle: prior?.importedTitle,
    };
  });
}

export function displayTitle(text: string) {
  if (text.length > 160) return "";
  return text
    .replace(/[\p{Cc}\p{Bidi_Control}]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

export function labelImport(
  rows: SessionRow[],
  imported: SessionSummary,
  title: string,
) {
  return rows.map((row) =>
    matches(row, imported)
      ? { ...row, importedTitle: displayTitle(title) || undefined }
      : row,
  );
}

export function sessionLabel(row: SessionRow, t: Text) {
  const handle = `${t("conversation")} ${row.number}`;
  return (
    row.title ??
    (row.importedTitle ? `${row.importedTitle} · ${handle}` : handle)
  );
}
