import { record, planId } from "./plan.js";
export const extensionActions = [
  "status",
  "enable",
  "reload",
  "disable",
  "plan",
  "uninstall",
] as const;
export type ExtensionAction = (typeof extensionActions)[number];
export type ExtensionCommand = {
  type: "extension.manage";
  action: ExtensionAction;
  ticket?: string;
};
export type ExtensionReport = {
  state: "absent" | "active" | "disabled" | "blocked";
  clients: number;
  result: "ready" | "planned" | "removed" | "unknown" | "failed";
  ticket?: string;
};
export function isExtensionCommand(x: unknown): x is ExtensionCommand {
  return (
    record(x) &&
    x.type === "extension.manage" &&
    extensionActions.some((a) => a === x.action) &&
    (x.action === "uninstall"
      ? Object.keys(x).length === 3 && planId(x.ticket)
      : Object.keys(x).length === 2)
  );
}
export function isExtensionReport(x: unknown): x is ExtensionReport {
  return (
    record(x) &&
    ["absent", "active", "disabled", "blocked"].some((a) => a === x.state) &&
    ["ready", "planned", "removed", "unknown", "failed"].some(
      (a) => a === x.result,
    ) &&
    Number.isSafeInteger(x.clients) &&
    Number(x.clients) >= 0 &&
    Number(x.clients) <= 32 &&
    (x.result === "planned"
      ? Object.keys(x).length === 4 && planId(x.ticket)
      : Object.keys(x).length === 3)
  );
}
