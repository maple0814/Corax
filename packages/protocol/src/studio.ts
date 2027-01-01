import { isRemoteRef } from "./model-ref.js";
import { isMessageQuery } from "./message-search.js";
import { isAnchor, type Anchor } from "./desk-actions.js";
export const editors = [
  "system",
  "code",
  "cursor",
  "windsurf",
  "zed",
  "idea",
  "webstorm",
  "pycharm",
] as const;
export type Editor = (typeof editors)[number];
export const scheduleLimit = 24;
export const taskTypes = [
  "changes",
  "test",
  "typecheck",
  "dev",
  "docs",
] as const;
export type TaskType = (typeof taskTypes)[number];
export const documentKinds = [
  "document",
  "report",
  "table",
  "diagram",
  "code",
] as const;
export type DocumentKind = (typeof documentKinds)[number];
export type Edition = { at: number; text: string; note: string };
export type Product = {
  id: string;
  anchor: Anchor;
  title: string;
  format: DocumentKind;
  versions: Edition[];
};
export type TerminalTab = {
  startedAt?: number;
  generation?: string;
  id: string;
  command: string;
  output: string;
  state: "running" | "ended" | "unknown";
  exit: number | null;
  cut: boolean;
};
export type TaskLog = {
  at: number;
  state: "done" | "waiting" | "acknowledged" | "error";
  detail: string;
};
export type Schedule = {
  id: string;
  task: TaskType;
  minutes: number;
  next: number;
  paused: boolean;
  history: TaskLog[];
};
export type Counter = {
  model: string;
  provider: string;
  agent: string;
  at: number;
  input: number | null;
  output: number | null;
  total: number | null;
};
export const discoveryTypes = ["mcp", "skill", "hook", "computer"] as const;
export type DiscoveryType = (typeof discoveryTypes)[number];
export const discoveryScopes = ["device", "workspace", "shared"] as const;
export type DiscoveryScope = (typeof discoveryScopes)[number];
export function isDiscoveryTypes(value: unknown): value is DiscoveryType[] {
  return (
    Array.isArray(value) &&
    value.length <= discoveryTypes.length &&
    new Set(value).size === value.length &&
    value.every((type) => one(type, discoveryTypes))
  );
}
export type Discovery = {
  agent: string;
  type: DiscoveryType;
  name: string;
  source: string;
  /** Stable display-only identity for a discovered item. */
  key?: string;
  scope?: DiscoveryScope;
  owner?: string;
};
export function discoveryKey(
  item: Pick<Discovery, "agent" | "type" | "name" | "source">,
) {
  let value = 0xcbf29ce484222325n;
  const input = `${item.type}\0${item.agent}\0${item.source}\0${item.name}`;
  for (const byte of new TextEncoder().encode(input))
    value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n);
  return value.toString(16).padStart(16, "0");
}
export type StudioRequest =
  | { kind: "findTools"; query: string }
  | { kind: "terminals"; metadataOnly?: true }
  | { kind: "prepareShell"; tab: string; command: string; generation?: string }
  | { kind: "runShell"; ticket: string }
  | {
      kind: "tab";
      tab: string;
      generation?: string;
      action: "stop" | "clear" | "close";
    }
  | { kind: "openLocal"; path: string; line: number; editor: Editor }
  | { kind: "browseLocal"; url: string }
  | { kind: "library" }
  | {
      kind: "createProduct";
      anchor: Anchor;
      title: string;
      format: DocumentKind;
      revision: number;
    }
  | {
      kind: "reviseProduct";
      id: string;
      text: string;
      note: string;
      revision: number;
    }
  | { kind: "removeProduct"; id: string; revision: number }
  | { kind: "schedules" }
  | { kind: "schedule"; task: TaskType; minutes: number; revision: number }
  | {
      kind: "changeSchedule";
      id: string;
      action: "pause" | "resume" | "remove" | "check" | "ack";
      revision: number;
    }
  | {
      kind: "assist";
      role: "tool" | "summary";
      ref: string;
      revision: number;
      input: string;
    }
  | { kind: "discover"; types?: DiscoveryType[] }
  | { kind: "counters"; since: number };
export type StudioResult =
  | {
      kind: "findTools";
      files: string[];
      products: { id: string; title: string }[];
      partial: boolean;
    }
  | { kind: "terminals"; tabs: TerminalTab[] }
  | {
      kind: "prepareShell";
      ticket: string;
      cwd: string;
      shell: string;
      command: string;
      tab: string;
    }
  | { kind: "runShell"; id: string }
  | { kind: "tab"; id: string }
  | { kind: "openLocal" }
  | { kind: "browseLocal" }
  | { kind: "library"; revision: number; items: Product[] }
  | { kind: "createProduct"; id: string }
  | { kind: "reviseProduct"; id: string }
  | { kind: "removeProduct"; id: string }
  | { kind: "schedules"; revision: number; items: Schedule[] }
  | { kind: "schedule"; id: string }
  | { kind: "changeSchedule"; id: string }
  | { kind: "assist"; role: "tool" | "summary"; ref: string; output: string }
  | {
      kind: "discover";
      items: Discovery[];
      partial: boolean;
      issues?: string[];
    }
  | { kind: "counters"; items: Counter[]; partial: boolean };
const obj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, n = 128): x is string =>
  typeof x === "string" && x.length <= n && !x.includes("\0");
const id = (x: unknown) => text(x) && /^[a-zA-Z0-9_-]+$/.test(x);
const nat = (x: unknown) => Number.isSafeInteger(x) && Number(x) >= 0;
const one = (v: unknown, keys: readonly string[]) => keys.some((k) => k === v);
const size = (x: object, n: number) => Object.keys(x).length === n;
const period = (x: unknown) => nat(x) && Number(x) >= 1 && Number(x) <= 43200;
export function isStudioRequest(x: Record<string, unknown>): boolean {
  switch (x.kind) {
    case "terminals":
      return size(x, 1) || (size(x, 2) && x.metadataOnly === true);
    case "library":
    case "schedules":
      return size(x, 1);
    case "assist":
      return (
        size(x, 5) &&
        (x.role === "summary" || x.role === "tool") &&
        isRemoteRef(x.ref) &&
        nat(x.revision) &&
        text(x.input, 8192) &&
        !!x.input.trim()
      );
    case "discover":
      return (
        size(x, 1) ||
        (size(x, 2) && isDiscoveryTypes(x.types) && x.types.length > 0)
      );
    case "findTools":
      return size(x, 2) && isMessageQuery(x.query);
    case "counters":
      return size(x, 2) && nat(x.since);
    case "prepareShell":
      return (
        (x.generation === undefined
          ? size(x, 3)
          : size(x, 4) && id(x.generation) && !!x.tab) &&
        (x.tab === "" || id(x.tab)) &&
        text(x.command, 2048) &&
        !!x.command.trim() &&
        !/[\r\n]/.test(x.command)
      );
    case "runShell":
      return size(x, 2) && id(x.ticket);
    case "tab":
      return (
        (x.generation === undefined
          ? size(x, 3)
          : size(x, 4) && id(x.generation)) &&
        id(x.tab) &&
        one(x.action, ["clear", "stop", "close"])
      );
    case "openLocal":
      return (
        size(x, 4) &&
        text(x.path, 1024) &&
        !!x.path &&
        nat(x.line) &&
        Number(x.line) > 0 &&
        Number(x.line) <= 10000000 &&
        one(x.editor, editors)
      );
    case "browseLocal":
      return (
        size(x, 2) &&
        text(x.url, 1024) &&
        /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}(?:\/[\w./-]*)?$/.test(
          x.url,
        )
      );
    case "createProduct":
      return (
        size(x, 5) &&
        isAnchor(x.anchor) &&
        nat(x.revision) &&
        text(x.title, 100) &&
        !!x.title.trim() &&
        one(x.format, documentKinds)
      );
    case "reviseProduct":
      return (
        size(x, 5) &&
        id(x.id) &&
        nat(x.revision) &&
        text(x.text, 65536) &&
        !!x.text.trim() &&
        text(x.note, 160) &&
        !!x.note.trim()
      );
    case "removeProduct":
      return size(x, 3) && id(x.id) && nat(x.revision);
    case "schedule":
      return (
        size(x, 4) &&
        one(x.task, taskTypes) &&
        period(x.minutes) &&
        nat(x.revision)
      );
    case "changeSchedule":
      return (
        size(x, 4) &&
        id(x.id) &&
        one(x.action, ["pause", "resume", "remove", "check", "ack"]) &&
        nat(x.revision)
      );
    default:
      return false;
  }
}
export function isProducts(x: unknown): x is Product[] {
  return (
    Array.isArray(x) &&
    x.length <= 64 &&
    x.every(
      (v) =>
        obj(v) &&
        size(v, 5) &&
        isAnchor(v.anchor) &&
        id(v.id) &&
        text(v.title, 100) &&
        one(v.format, documentKinds) &&
        Array.isArray(v.versions) &&
        v.versions.length > 0 &&
        v.versions.length <= 32 &&
        v.versions.every(
          (e) =>
            obj(e) &&
            size(e, 3) &&
            nat(e.at) &&
            text(e.text, 65536) &&
            text(e.note, 160),
        ),
    )
  );
}
export function isSchedules(x: unknown): x is Schedule[] {
  return (
    Array.isArray(x) &&
    x.length <= scheduleLimit &&
    x.every(
      (v) =>
        obj(v) &&
        size(v, 6) &&
        id(v.id) &&
        one(v.task, taskTypes) &&
        period(v.minutes) &&
        nat(v.next) &&
        typeof v.paused === "boolean" &&
        Array.isArray(v.history) &&
        v.history.length <= 20 &&
        v.history.every(
          (h) =>
            obj(h) &&
            size(h, 3) &&
            nat(h.at) &&
            one(h.state, ["done", "waiting", "error", "acknowledged"]) &&
            text(h.detail, 180),
        ),
    )
  );
}
function validDiscoveryItems(items: unknown): items is Discovery[] {
  if (!Array.isArray(items) || items.length > 256) return false;
  const keys = new Set<string>();
  for (const item of items) {
    if (
      !obj(item) ||
      !text(item.agent) ||
      !text(item.name, 200) ||
      !text(item.source, 1024) ||
      !one(item.type, discoveryTypes) ||
      (item.key !== undefined &&
        (typeof item.key !== "string" || !/^[a-f0-9]{16}$/.test(item.key))) ||
      (item.scope !== undefined && !one(item.scope, discoveryScopes)) ||
      (item.owner !== undefined && !text(item.owner, 128)) ||
      !size(
        item,
        4 +
          Number(item.key !== undefined) +
          Number(item.scope !== undefined) +
          Number(item.owner !== undefined),
      )
    )
      return false;
    const key =
      item.key ??
      discoveryKey({
        type: item.type as DiscoveryType,
        agent: item.agent,
        source: item.source,
        name: item.name,
      });
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

export function isStudioResult(x: Record<string, unknown>) {
  switch (x.kind) {
    case "findTools":
      return (
        size(x, 4) &&
        typeof x.partial === "boolean" &&
        Array.isArray(x.files) &&
        x.files.length <= 24 &&
        x.files.every((f) => text(f, 1024)) &&
        Array.isArray(x.products) &&
        x.products.length <= 64 &&
        x.products.every(
          (p) => obj(p) && size(p, 2) && id(p.id) && text(p.title, 100),
        )
      );
    case "openLocal":
    case "browseLocal":
      return size(x, 1);
    case "terminals":
      return (
        size(x, 2) &&
        Array.isArray(x.tabs) &&
        x.tabs.length <= 6 &&
        x.tabs.every(
          (r) =>
            obj(r) &&
            (r.generation === undefined
              ? size(r, 6) && r.startedAt === undefined
              : size(r, 8) && id(r.generation) && nat(r.startedAt)) &&
            id(r.id) &&
            text(r.command, 2048) &&
            text(r.output, 16500) &&
            typeof r.cut === "boolean" &&
            one(r.state, ["running", "ended", "unknown"]) &&
            (r.exit === null || Number.isSafeInteger(r.exit)),
        )
      );
    case "prepareShell":
      return (
        size(x, 6) &&
        id(x.ticket) &&
        text(x.cwd, 4096) &&
        text(x.shell, 4096) &&
        text(x.command, 2048) &&
        id(x.tab)
      );
    case "runShell":
    case "tab":
    case "createProduct":
    case "reviseProduct":
    case "removeProduct":
    case "schedule":
    case "changeSchedule":
      return size(x, 2) && id(x.id);
    case "library":
      return size(x, 3) && nat(x.revision) && isProducts(x.items);
    case "schedules":
      return size(x, 3) && nat(x.revision) && isSchedules(x.items);
    case "assist":
      return (
        size(x, 4) &&
        (x.role === "summary" || x.role === "tool") &&
        isRemoteRef(x.ref) &&
        text(x.output, 16384) &&
        !!x.output.trim()
      );
    case "discover":
      return (
        size(x, 3 + Number(x.issues !== undefined)) &&
        (x.issues === undefined ||
          (x.partial === true &&
            Array.isArray(x.issues) &&
            x.issues.length <= 32 &&
            x.issues.every((s) => text(s, 128)))) &&
        typeof x.partial === "boolean" &&
        validDiscoveryItems(x.items)
      );
    case "counters":
      return (
        size(x, 3) &&
        typeof x.partial === "boolean" &&
        Array.isArray(x.items) &&
        x.items.length <= 512 &&
        x.items.every(
          (r) =>
            obj(r) &&
            size(r, 7) &&
            text(r.model, 256) &&
            text(r.provider, 256) &&
            text(r.agent) &&
            nat(r.at) &&
            [r.input, r.output, r.total].every((i) => i === null || nat(i)),
        )
      );
    default:
      return false;
  }
}
