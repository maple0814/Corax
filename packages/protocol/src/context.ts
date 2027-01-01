import { memoryScopes, type MemoryScope } from "./memory.js";

// Only provenance and accounting cross the bridge; rule text is never a payload.
export const contextSources = {
  request: {
    scope: "run",
    trust: "user",
    priority: 100,
    provenance: "message.created",
  },
  materials: {
    scope: "run",
    trust: "external",
    priority: 90,
    provenance: "turn.send.materials",
  },
  agents: {
    scope: "project",
    trust: "external",
    priority: 80,
    provenance: "AGENTS.md",
  },
  standards: {
    scope: "project",
    trust: "external",
    priority: 70,
    provenance: "docs/ENGINEERING_STANDARDS.md",
  },
  skill: {
    scope: "project",
    trust: "external",
    priority: 66,
    provenance: "review:resources/read",
  },
  memory: {
    scope: "project",
    trust: "user",
    priority: 65,
    provenance: "memory.confirm",
  },
  workspace: {
    scope: "workspace",
    trust: "runner",
    priority: 60,
    provenance: "workspace.status",
  },
  history: {
    scope: "run",
    trust: "external",
    priority: 40,
    provenance: "session.events",
  },
} as const;
export const builtinReviewSource = {
  ...contextSources.skill,
  provenance: "review:builtin",
} as const;
export type ContextSource = keyof typeof contextSources;
export const contextOrder = Object.keys(contextSources) as ContextSource[];
export type ContextFragment = (
  (typeof contextSources)[ContextSource] | typeof builtinReviewSource
) & {
  source: ContextSource;
  bytes: number;
  redacted: boolean;
  truncated: boolean;
  state: "included" | "missing" | "unavailable" | "empty" | "omitted";
  persistBody: false;
};
export type ContextAudit = {
  version: 1;
  bytes: number;
  tokenEstimate: number;
  historyThroughSeq: number;
  fragments: ContextFragment[];
};
export const contextBudget = 96 * 1024;
// The fragment's project scope is an assembly boundary, not a memory owner.
export function isContextMemoryScopes(
  value: unknown,
  audit: ContextAudit,
): value is MemoryScope[] {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > memoryScopes.length
  )
    return false;
  const expected = memoryScopes.filter((scope) => value.includes(scope));
  return (
    expected.length === value.length &&
    expected.every((scope, i) => value[i] === scope) &&
    audit.fragments.some(
      (f) =>
        f.source === "memory" &&
        f.state === "included" &&
        !f.truncated &&
        !f.redacted,
    )
  );
}
function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function isContextAudit(value: unknown): value is ContextAudit {
  if (
    !object(value) ||
    value.version !== 1 ||
    Object.keys(value).length !== 5 ||
    !count(value.bytes) ||
    value.bytes > contextBudget ||
    !count(value.historyThroughSeq) ||
    value.tokenEstimate !== Math.ceil(value.bytes / 4) ||
    !Array.isArray(value.fragments) ||
    value.fragments.length < 5 ||
    value.fragments.length > 8
  )
    return false;
  const names = value.fragments.map((x) => (object(x) ? x.source : undefined));
  const expected = contextOrder.filter(
    (x) =>
      (x !== "skill" && x !== "memory" && x !== "materials") ||
      names.includes(x),
  );
  if (expected.length !== names.length) return false;
  let total = 0;
  for (const [i, fragment] of value.fragments.entries()) {
    const source = expected[i]!;
    if (
      !object(fragment) ||
      fragment.source !== source ||
      Object.keys(fragment).length !== 10 ||
      !Object.entries(
        source === "skill" &&
          fragment.provenance === builtinReviewSource.provenance
          ? builtinReviewSource
          : contextSources[source],
      ).every(([key, expected]) => fragment[key] === expected) ||
      !count(fragment.bytes) ||
      typeof fragment.redacted !== "boolean" ||
      typeof fragment.truncated !== "boolean" ||
      fragment.persistBody !== false ||
      (fragment.state === "included") !== fragment.bytes > 0 ||
      (fragment.state === "omitted" && !fragment.truncated) ||
      !["included", "missing", "unavailable", "empty", "omitted"].some(
        (state) => state === fragment.state,
      )
    )
      return false;
    total += fragment.bytes;
  }
  return total <= value.bytes;
}
