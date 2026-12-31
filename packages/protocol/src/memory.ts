import { isAnchor, type Anchor } from "./desk-actions.js";
import { isRemoteRef } from "./model-ref.js";
import { isModelSelection } from "./composer.js";
import { record, shortText, planId } from "./plan.js";
export const memoryScopes = [
  "global",
  "project",
  "workspace",
  "run",
  "execution",
] as const;
export type MemoryScope = (typeof memoryScopes)[number];
export type MemoryCommand = { sessionId?: string } & (
  { native: true; executor?: never } | { executor?: string; native?: never }
) &
  (
    | { type: "memory.list"; offset?: number }
    | {
        type: "memory.propose";
        scope: MemoryScope;
        key: string;
        value: string;
        days: number;
        anchor?: Anchor;
      }
    | { type: "memory.confirm" | "memory.revoke" | "memory.delete"; id: string }
    | { type: "memory.extract"; sessionId: string }
  );
export type MemoryRecord = {
  id: string;
  key: string;
  value: string;
  scope: MemoryScope;
  owner: string;
  source: "user" | "verification";
  provenance: string;
  confidence: number;
  created: number;
  updated: number;
  expires: number;
  state: "candidate" | "active" | "expired" | "revoked" | "superseded";
  redacted: false;
};
const scope = (v: unknown): v is MemoryScope =>
  memoryScopes.some((x) => x === v);
export function isMemoryCommand(v: unknown): v is MemoryCommand {
  if (!record(v)) return false;
  if (v.sessionId !== undefined && !planId(v.sessionId)) return false;
  if (v.native !== undefined && (v.native !== true || v.executor !== undefined))
    return false;
  if (
    v.executor !== undefined &&
    !isRemoteRef(v.executor) &&
    !isModelSelection({ id: v.executor })
  )
    return false;
  const n =
    Object.keys(v).length -
    (v.sessionId === undefined ? 0 : 1) -
    (v.native === undefined ? 0 : 1) -
    (v.executor === undefined ? 0 : 1);
  switch (v.type) {
    case "memory.list":
      return v.offset === undefined
        ? n === 1
        : n === 2 &&
            Number.isSafeInteger(v.offset) &&
            Number(v.offset) >= 0 &&
            Number(v.offset) <= 512;
    case "memory.propose":
      return (
        (v.anchor === undefined
          ? n === 5
          : n === 6 &&
            isAnchor(v.anchor) &&
            v.anchor.group === v.sessionId &&
            v.scope === "project") &&
        scope(v.scope) &&
        v.scope !== "run" &&
        planId(v.key) &&
        shortText(v.value, 512) &&
        Number.isInteger(v.days) &&
        Number(v.days) > 0 &&
        Number(v.days) <= 365
      );
    case "memory.extract":
      return n === 1 && planId(v.sessionId);
    case "memory.confirm":
    case "memory.revoke":
    case "memory.delete":
      return n === 2 && planId(v.id);
    default:
      return false;
  }
}
export function isMemoryRecord(v: unknown): v is MemoryRecord {
  return (
    record(v) &&
    Object.keys(v).length === 13 &&
    planId(v.id) &&
    planId(v.key) &&
    shortText(v.value, 512) &&
    scope(v.scope) &&
    shortText(v.owner, 256) &&
    (v.source === "user" || v.source === "verification") &&
    shortText(v.provenance, 256) &&
    [0, 1].includes(Number(v.confidence)) &&
    typeof v.confidence === "number" &&
    Number.isSafeInteger(v.created) &&
    Number.isSafeInteger(v.updated) &&
    Number.isSafeInteger(v.expires) &&
    Number(v.expires) > Number(v.created) &&
    v.redacted === false &&
    ["candidate", "active", "expired", "revoked", "superseded"].some(
      (s) => s === v.state,
    )
  );
}
