import type { CliAgent } from "@corax/protocol";
export type Product = CliAgent | "corax";
export const products = [
  "codex",
  "claude-code",
  "gemini",
  "antigravity",
  "grok-build",
  "corax",
] as const satisfies readonly Product[];
export type Release = {
  installed: boolean;
  current: string | null;
  latest: string | null;
  failed: boolean;
};
function validVersion(v: unknown): v is string | null {
  return (
    v === null ||
    (typeof v === "string" &&
      /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(v))
  );
}
export function readRelease(value: unknown): Release {
  if (
    value &&
    typeof value === "object" &&
    "installed" in value &&
    typeof value.installed === "boolean" &&
    "failed" in value &&
    typeof value.failed === "boolean" &&
    "current" in value &&
    validVersion(value.current) &&
    "latest" in value &&
    validVersion(value.latest)
  )
    return {
      installed: value.installed,
      failed: value.failed,
      current: value.current,
      latest: value.latest,
    };
  throw Error("invalid_release");
}
export function releaseStatus(item?: Release) {
  if (!item) return "refreshChecking";
  if (item.failed) return "refreshFailed";
  if (!item.installed) return "refreshMissing";
  if (!item.latest || !item.current) return "refreshUnknown";
  const target = item.latest.split(".").map(Number);
  const current = item.current.split(".").map(Number);
  const diff = target.findIndex((v, i) => v !== current[i]);
  return diff >= 0 && target[diff] > current[diff]
    ? "refreshNew"
    : "refreshLatest";
}
