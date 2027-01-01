import { record, planId } from "./plan.js";
export const extensionActions = [
  "status",
  "enable",
  "enable-skill",
  "disable-skill",
  "enable-mcp",
  "disable-mcp",
  "check-mcp",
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
export type ExtensionControls = { skill: boolean; mcp: boolean };
export const extensionHealthCodes = [
  "discovery_failed",
  "mcp_check_failed",
  "configuration_invalid",
  "blocked",
] as const;
export type ExtensionHealthCode = (typeof extensionHealthCodes)[number];
export type ExtensionHealth = {
  status: "healthy" | "attention" | "blocked";
  issues: ExtensionHealthCode[];
};
export type ExtensionReport = {
  controls?: ExtensionControls;
  health?: ExtensionHealth;
  state: "absent" | "active" | "disabled" | "blocked";
  clients: number;
  result: "ready" | "checked" | "planned" | "removed" | "unknown" | "failed";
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
  if (!record(x)) return false;
  const { controls } = x;
  const { health } = x;
  if (
    health !== undefined &&
    (!record(health) ||
      Object.keys(health).length !== 2 ||
      !["healthy", "attention", "blocked"].some(
        (status) => status === health.status,
      ) ||
      !Array.isArray(health.issues) ||
      health.issues.length > extensionHealthCodes.length ||
      (health.status === "healthy") !== (health.issues.length === 0) ||
      !health.issues.every((issue) =>
        extensionHealthCodes.includes(issue as ExtensionHealthCode),
      ) ||
      new Set(health.issues).size !== health.issues.length)
  )
    return false;
  if (
    controls !== undefined &&
    (!record(controls) ||
      Object.keys(controls).length !== 2 ||
      typeof controls.skill !== "boolean" ||
      typeof controls.mcp !== "boolean" ||
      x.state === "blocked" ||
      (x.state === "active") !== (controls.skill || controls.mcp) ||
      (!controls.mcp && x.clients !== 0))
  )
    return false;
  if (x.result === "checked" && !controls?.mcp) return false;
  const fields = (controls ? 4 : 3) + Number(health !== undefined);
  return (
    ["absent", "active", "disabled", "blocked"].some((a) => a === x.state) &&
    ["ready", "checked", "planned", "removed", "unknown", "failed"].some(
      (a) => a === x.result,
    ) &&
    Number.isSafeInteger(x.clients) &&
    Number(x.clients) >= 0 &&
    Number(x.clients) <= 32 &&
    (x.result === "planned"
      ? Object.keys(x).length === fields + 1 && planId(x.ticket)
      : Object.keys(x).length === fields)
  );
}
