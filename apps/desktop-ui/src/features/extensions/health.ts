import type { ExtensionHealthCode, ExtensionReport } from "@corax/protocol";

export function extensionIssues(
  report?: ExtensionReport,
): ExtensionHealthCode[] {
  if (report?.health?.issues.length) return report.health.issues;
  if (
    report?.state === "blocked" ||
    report?.result === "failed" ||
    report?.result === "unknown"
  )
    return ["blocked"];
  return [];
}
