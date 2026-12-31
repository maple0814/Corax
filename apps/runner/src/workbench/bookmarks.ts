import {
  anchorKey,
  bookmarkLimit,
  isBookmarkList,
  type Bookmark,
  type DeskRequest,
  type DeskResult,
} from "@corax/protocol";
import type { PersistenceStore } from "../persistence/store-port.js";
import { makeWorkspaceId } from "../persistence/session-repository.js";
import { readMarks } from "../persistence/session-marks.js";
import { redactSensitiveText } from "../security/redaction.js";
import { publicThrough } from "./fork.js";

export function manageBookmarks(
  store: PersistenceStore,
  workspace: string,
  request: Extract<DeskRequest, { kind: "bookmark" | "bookmarks" }>,
): DeskResult {
  const db = store.desk;
  if (!db) throw Error("desk_unavailable");
  const owner = makeWorkspaceId(workspace);
  const { revision, items } = db.get(owner, "message-bookmarks") ?? {
    revision: 0,
    items: [],
  };
  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !isBookmarkList(items)
  )
    throw Error("desk_invalid");
  if (request.kind === "bookmarks") {
    const checked = items.map((b) => {
      const { group, thread } = b.anchor;
      if (store.findSession?.(workspace, group)?.threadId !== thread)
        throw Error("desk_scope");
      return {
        ...b,
        archived: readMarks(db.get(group, "organization"), thread).archived,
      };
    });
    return { kind: "bookmarks", revision, items: checked };
  }
  const { anchor, saved } = request;
  if (store.findSession?.(workspace, anchor.group)?.threadId !== anchor.thread)
    throw Error("desk_scope");
  const next: Bookmark[] = items.filter(
    (b) => anchorKey(b.anchor) !== anchorKey(anchor),
  );
  if (request.revision !== revision || saved === (next.length !== items.length))
    throw Error("desk_conflict");
  if (saved) {
    if (items.length >= bookmarkLimit) throw Error("desk_limit");
    if (readMarks(db.get(anchor.group, "organization"), anchor.thread).archived)
      throw Error("desk_scope");
    const { last } = publicThrough(store, workspace, anchor, true);
    const preview = redactSensitiveText(last.text, 8192)
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, 128)
      .replace(/[\uD800-\uDBFF]$/, "");
    next.unshift({ anchor, role: last.role, preview, archived: false });
  }
  if (!isBookmarkList(next)) throw Error("desk_invalid");
  db.set(
    owner,
    "message-bookmarks",
    { revision: revision + 1, items: next },
    revision,
  );
  return { kind: "bookmark", anchor, saved, revision: revision + 1 };
}
