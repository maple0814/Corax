import {
  isStudioRequest,
  isStudioResult,
  type StudioRequest,
  type StudioResult,
} from "./studio.js";
import {
  organizationActions,
  isSessionMarks,
  type OrganizationAction,
  type SessionMarks,
} from "./session-organization.js";
import { isIdentifier } from "./identifier.js";
import { isMaterials, type ContextReference } from "./materials.js";
export type Anchor = {
  group: string;
  thread: string;
  message: string;
  seq: number;
};
export type Bookmark = {
  anchor: Anchor;
  role: "user" | "assistant";
  preview: string;
  archived: boolean;
};
export const bookmarkLimit = 128;
export function anchorKey(a: Anchor) {
  return JSON.stringify([a.group, a.thread, a.seq, a.message]);
}
export function isBookmarkList(items: unknown): items is Bookmark[] {
  return (
    Array.isArray(items) &&
    items.length <= bookmarkLimit &&
    items.every(
      (b: unknown) =>
        obj(b) &&
        Object.keys(b).length === 4 &&
        isAnchor(b.anchor) &&
        (b.role === "user" || b.role === "assistant") &&
        str(b.preview, 128) &&
        !!b.preview.trim() &&
        typeof b.archived === "boolean",
    ) &&
    new Set(items.map((b) => anchorKey(b.anchor))).size === items.length
  );
}
export type PendingInput = {
  id: string;
  text: string;
  materials: ContextReference[];
  target: string;
};
export type WorkEnvironment = { path: string; branch: string; head: string };
export type TreeList = {
  kind: "trees";
  root: string;
  repository: string;
  version: string;
  trees: WorkEnvironment[];
  dirty: boolean;
};
export type FileChange = {
  path: string;
  status: string;
  prior?: string;
  digest: string;
  patch: string;
  binary: boolean;
  added: number;
  removed: number;
};
export type ChangeSet = {
  head: string;
  branch: string;
  version: string;
  files: FileChange[];
  trees: WorkEnvironment[];
  partial: boolean;
};
export const operations = [
  "stage",
  "unstage",
  "commit",
  "push",
  "pr",
  "restore",
  "merge",
  "worktree",
] as const;
export type GitAction = (typeof operations)[number];
export type ReviewOwner = { group: string; thread: string };
export type TurnStat = {
  turn: string;
  count: number;
  added: number;
  removed: number;
  partial: boolean;
};
export type Delivery = {
  action: GitAction;
  state: "completed" | "unknown";
  at: number;
  branch: string;
  head: string;
  result: string;
  target: string;
};
export type Layer = "staged" | "unstaged";
export type Revision = {
  source?: ReviewOwner;
  action: GitAction;
  version: string;
  paths: string[];
  argument: string;
};
export type ReadingPoint = { id: string; offset: number };
export type ReadingState = { point: ReadingPoint | null; seen: number };
export type DeskRequest =
  | StudioRequest
  | { kind: "trees" }
  | { kind: "resumeState"; group: string; thread: string }
  | {
      kind: "draft";
      group: string;
      thread: string;
      revision: number;
      text: string;
    }
  | { kind: "reading"; group: string; thread: string; state: ReadingState }
  | {
      kind: "organize";
      group: string;
      thread: string;
      action: OrganizationAction;
      revision: number;
    }
  | { kind: "paths"; dir: string }
  | { kind: "read"; path: string }
  | { kind: "bookmarks" }
  | { kind: "bookmark"; anchor: Anchor; saved: boolean; revision: number }
  | { kind: "fork"; anchor: Anchor; mode: "branch" | "answer" | "edit" }
  | { kind: "load"; group: string; thread: string }
  | {
      kind: "save";
      group: string;
      thread: string;
      revision: number;
      items: PendingInput[];
    }
  | {
      kind: "steer";
      group: string;
      thread: string;
      turn: string;
      instance: string;
      text: string;
      id: string;
    }
  | { kind: "compare"; base: string }
  | { kind: "deliveries"; group: string; thread: string }
  | {
      kind: "review";
      layer?: Layer;
      group?: string;
      turn?: string;
      original?: true;
    }
  | { kind: "attachments"; group: string; thread: string; message: string }
  | { kind: "propose"; revision: Revision }
  | { kind: "confirm"; digest: string };
export type DeskResult =
  | StudioResult
  | TreeList
  | { kind: "bookmarks"; items: Bookmark[]; revision: number }
  | { kind: "bookmark"; anchor: Anchor; saved: boolean; revision: number }
  | {
      kind: "resumeState";
      group: string;
      thread: string;
      revision: number;
      text: string;
      state: ReadingState;
    }
  | {
      kind: "draft";
      group: string;
      thread: string;
      revision: number;
      stored: boolean;
    }
  | { kind: "reading"; group: string; thread: string; seen: number }
  | { kind: "organize"; group: string; thread: string; marks: SessionMarks }
  | { kind: "paths"; entries: { name: string; dir: boolean }[] }
  | { kind: "read"; item: ContextReference }
  | {
      kind: "fork";
      group: string;
      thread: string;
      prompt?: string;
      materials?: ContextReference[];
      truncated: boolean;
    }
  | {
      kind: "load";
      stats?: TurnStat[];
      revision: number;
      items: PendingInput[];
      parent?: Anchor;
      truncated?: boolean;
      reanswer?: boolean;
      older?: string[];
      references: { id: string; items: ContextReference[] }[];
      notes: { turn: string; text: string; status: string }[];
    }
  | { kind: "save"; revision: number }
  | { kind: "steer"; status: "accepted" | "unknown" | "refused" }
  | { kind: "attachments"; items: ContextReference[] }
  | {
      kind: "compare";
      base: string;
      oid: string;
      ancestor: string;
      ahead: number;
      behind: number;
      changes: ChangeSet;
    }
  | { kind: "deliveries"; items: Delivery[] }
  | { kind: "review"; changes: ChangeSet }
  | { kind: "propose"; digest: string; summary: string }
  | { kind: "confirm"; result: string };
export type DeskCommand = { type: "desk.action"; request: DeskRequest };
function obj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function str(v: unknown, max = 4096): v is string {
  return typeof v === "string" && v.length <= max && !v.includes("\0");
}
function n(v: unknown) {
  return Number.isSafeInteger(v) && Number(v) >= 0;
}
function hash(v: unknown) {
  return str(v, 64) && /^[a-f0-9]{64}$/.test(v);
}
function owner(v: Record<string, unknown>) {
  return isIdentifier(v.group) && isIdentifier(v.thread);
}
export function isAnchor(v: unknown): v is Anchor {
  return (
    obj(v) &&
    owner(v) &&
    str(v.message, 512) &&
    !!v.message &&
    n(v.seq) &&
    Number(v.seq) > 0 &&
    Object.keys(v).length === 4
  );
}
export function isPending(v: unknown): v is PendingInput[] {
  return (
    Array.isArray(v) &&
    v.length <= 8 &&
    v.every(
      (i) =>
        obj(i) &&
        Object.keys(i).length === 4 &&
        isIdentifier(i.id) &&
        str(i.text, 65536) &&
        !!i.text.trim() &&
        !i.text.trimStart().startsWith("/") &&
        str(i.target, 8192) &&
        Array.isArray(i.materials) &&
        (!i.materials.length || isMaterials(i.materials)),
    ) &&
    new Set(v.map((i) => i.id)).size === v.length &&
    new TextEncoder().encode(JSON.stringify(v)).length <= 110 * 1024
  );
}
function revision(v: unknown): v is Revision {
  return (
    obj(v) &&
    (v.source === undefined
      ? Object.keys(v).length === 4
      : Object.keys(v).length === 5 &&
        obj(v.source) &&
        Object.keys(v.source).length === 2 &&
        owner(v.source)) &&
    operations.some((a) => a === v.action) &&
    hash(v.version) &&
    str(v.argument, 512) &&
    Array.isArray(v.paths) &&
    v.paths.length <= 80 &&
    v.paths.every((p) => str(p, 1024) && p.length > 0) &&
    new Set(v.paths).size === v.paths.length
  );
}
export function isReadingState(v: unknown): v is ReadingState {
  if (!obj(v) || Object.keys(v).length !== 2 || !n(v.seen)) return false;
  const p = v.point;
  return (
    p === null ||
    (obj(p) &&
      Object.keys(p).length === 2 &&
      str(p.id, 1024) &&
      !!p.id &&
      typeof p.offset === "number" &&
      Number.isFinite(p.offset) &&
      Math.abs(p.offset) <= 1e8)
  );
}
export function isDeskRequest(v: unknown): v is DeskRequest {
  if (!obj(v)) return false;
  const size = Object.keys(v).length;
  switch (v.kind) {
    case "trees":
      return size === 1;
    case "resumeState":
      return size === 3 && owner(v);
    case "draft":
      return size === 5 && owner(v) && n(v.revision) && str(v.text, 65536);
    case "reading":
      return size === 4 && owner(v) && isReadingState(v.state);
    case "organize":
      return (
        size === 5 &&
        owner(v) &&
        n(v.revision) &&
        organizationActions.some((a) => a === v.action)
      );
    case "paths":
      return size === 2 && str(v.dir, 1024);
    case "read":
      return size === 2 && str(v.path, 1024) && !!v.path;
    case "bookmarks":
      return size === 1;
    case "bookmark":
      return (
        size === 4 &&
        isAnchor(v.anchor) &&
        typeof v.saved === "boolean" &&
        n(v.revision)
      );
    case "fork":
      return (
        size === 3 &&
        isAnchor(v.anchor) &&
        (v.mode === "answer" || v.mode === "edit" || v.mode === "branch")
      );
    case "load":
      return size === 3 && owner(v);
    case "save":
      return size === 5 && owner(v) && n(v.revision) && isPending(v.items);
    case "steer":
      return (
        size === 7 &&
        owner(v) &&
        isIdentifier(v.turn) &&
        isIdentifier(v.instance) &&
        isIdentifier(v.id) &&
        str(v.text, 4096) &&
        !!v.text.trim() &&
        !v.text.trimStart().startsWith("/")
      );
    case "attachments":
      return size === 4 && owner(v) && isIdentifier(v.message);
    case "compare":
      return (
        size === 2 && str(v.base, 96) && /^[a-z0-9][a-z0-9._/-]*$/i.test(v.base)
      );
    case "deliveries":
      return size === 3 && owner(v);
    case "review":
      if (v.layer !== undefined)
        return size === 2 && (v.layer === "staged" || v.layer === "unstaged");
      if (v.original !== undefined)
        return v.original === true && size === 3 && isIdentifier(v.group);
      return (
        size === 1 ||
        (isIdentifier(v.group) &&
          ((size === 2 && v.turn === undefined) ||
            (size === 3 && isIdentifier(v.turn))))
      );
    case "propose":
      return size === 2 && revision(v.revision);
    case "confirm":
      return size === 2 && hash(v.digest);
    default:
      return isStudioRequest(v);
  }
}
export function isChanges(v: unknown): v is ChangeSet {
  return (
    obj(v) &&
    hash(v.version) &&
    str(v.head, 64) &&
    str(v.branch, 256) &&
    typeof v.partial === "boolean" &&
    Array.isArray(v.trees) &&
    v.trees.length <= 64 &&
    v.trees.every(
      (t) => obj(t) && str(t.path) && str(t.branch, 256) && str(t.head, 64),
    ) &&
    Array.isArray(v.files) &&
    v.files.length <= 80 &&
    v.files.every(
      (f) =>
        obj(f) &&
        str(f.path, 1024) &&
        str(f.status, 2) &&
        (f.prior === undefined || str(f.prior, 1024)) &&
        hash(f.digest) &&
        str(f.patch, 65536) &&
        typeof f.binary === "boolean" &&
        n(f.added) &&
        n(f.removed),
    )
  );
}
function treePath(path: unknown): path is string {
  return (
    str(path) && /^(?:\/|[a-z]:\\|\\\\)/i.test(path) && !/[\r\n]/.test(path)
  );
}
export function isTreeList(v: unknown): v is TreeList {
  if (
    !obj(v) ||
    v.kind !== "trees" ||
    Object.keys(v).length !== 6 ||
    !treePath(v.root) ||
    !hash(v.version) ||
    !hash(v.repository) ||
    typeof v.dirty !== "boolean" ||
    !Array.isArray(v.trees) ||
    !v.trees.length ||
    v.trees.length > 64
  )
    return false;
  const seen = new Set<string>();
  for (const tree of v.trees) {
    if (
      !obj(tree) ||
      Object.keys(tree).length !== 3 ||
      !treePath(tree.path) ||
      seen.has(tree.path) ||
      !str(tree.branch, 256) ||
      /[\r\n]/.test(tree.branch) ||
      !str(tree.head, 64) ||
      !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(tree.head)
    )
      return false;
    seen.add(tree.path);
  }
  return seen.has(v.root);
}
function oid(v: unknown) {
  return str(v, 64) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v);
}
export function isTurnStat(v: unknown): v is TurnStat {
  return (
    obj(v) &&
    Object.keys(v).length === 5 &&
    isIdentifier(v.turn) &&
    n(v.count) &&
    Number(v.count) <= 80 &&
    n(v.added) &&
    n(v.removed) &&
    typeof v.partial === "boolean"
  );
}
export function isDelivery(v: unknown): v is Delivery {
  return (
    obj(v) &&
    Object.keys(v).length === 7 &&
    operations.some((a) => a === v.action) &&
    (v.state === "completed" || v.state === "unknown") &&
    n(v.at) &&
    str(v.branch, 256) &&
    oid(v.head) &&
    str(v.target, 512) &&
    str(v.result)
  );
}
export function isDeskResult(v: unknown): v is DeskResult {
  if (
    !obj(v) ||
    new TextEncoder().encode(JSON.stringify(v)).length > 480 * 1024
  )
    return false;
  switch (v.kind) {
    case "trees":
      return isTreeList(v);
    case "resumeState":
      return (
        Object.keys(v).length === 6 &&
        owner(v) &&
        n(v.revision) &&
        str(v.text, 65536) &&
        isReadingState(v.state)
      );
    case "draft":
      return (
        Object.keys(v).length === 5 &&
        owner(v) &&
        n(v.revision) &&
        typeof v.stored === "boolean"
      );
    case "reading":
      return Object.keys(v).length === 4 && owner(v) && n(v.seen);
    case "organize":
      return Object.keys(v).length === 4 && owner(v) && isSessionMarks(v.marks);
    case "paths":
      return (
        Array.isArray(v.entries) &&
        v.entries.length <= 250 &&
        v.entries.every(
          (e) => obj(e) && str(e.name, 256) && typeof e.dir === "boolean",
        )
      );
    case "read":
      return isMaterials([v.item]);
    case "bookmarks":
      return (
        Object.keys(v).length === 3 && n(v.revision) && isBookmarkList(v.items)
      );
    case "bookmark":
      return (
        Object.keys(v).length === 4 &&
        n(v.revision) &&
        isAnchor(v.anchor) &&
        typeof v.saved === "boolean"
      );
    case "fork":
      return (
        owner(v) &&
        typeof v.truncated === "boolean" &&
        (v.prompt === undefined || str(v.prompt, 65536)) &&
        (v.materials === undefined || (!!v.prompt && isMaterials(v.materials)))
      );
    case "load":
      return (
        n(v.revision) &&
        isPending(v.items) &&
        (v.stats === undefined ||
          (Array.isArray(v.stats) &&
            v.stats.length <= 96 &&
            v.stats.every(isTurnStat))) &&
        (v.older === undefined ||
          (Array.isArray(v.older) &&
            v.older.length <= 512 &&
            v.older.every(isIdentifier))) &&
        (v.parent === undefined || isAnchor(v.parent)) &&
        (v.truncated === undefined || typeof v.truncated === "boolean") &&
        (v.reanswer === undefined || typeof v.reanswer === "boolean") &&
        Array.isArray(v.references) &&
        v.references.length <= 64 &&
        v.references.every(
          (i) => obj(i) && isIdentifier(i.id) && isMaterials(i.items),
        ) &&
        Array.isArray(v.notes) &&
        v.notes.length <= 32 &&
        v.notes.every(
          (i) =>
            obj(i) &&
            isIdentifier(i.turn) &&
            str(i.text, 4096) &&
            str(i.status, 16),
        )
      );
    case "save":
      return n(v.revision);
    case "steer":
      return (
        v.status === "accepted" ||
        v.status === "unknown" ||
        v.status === "refused"
      );
    case "attachments":
      return isMaterials(v.items);
    case "deliveries":
      return (
        Object.keys(v).length === 2 &&
        Array.isArray(v.items) &&
        v.items.length <= 20 &&
        v.items.every(isDelivery)
      );
    case "compare":
      return (
        Object.keys(v).length === 7 &&
        str(v.base, 96) &&
        oid(v.oid) &&
        oid(v.ancestor) &&
        n(v.ahead) &&
        n(v.behind) &&
        isChanges(v.changes)
      );
    case "review":
      return isChanges(v.changes);
    case "propose":
      return hash(v.digest) && str(v.summary, 16384);
    case "confirm":
      return str(v.result);
    default:
      return isStudioResult(v);
  }
}
