import { isProviderId, isRemoteModel, isRemoteRef } from "./model-ref.js";
import { mainRef } from "./agent-routing.js";
import { isModelSelection } from "./composer.js";
import { record, shortText } from "./plan.js";
export type ProviderInfo = {
  id: string;
  name: string;
  baseUrl: string;
  models: string[];
};
export type ProviderSettings = {
  providers: ProviderInfo[];
  // Absent on older Runners and in projects without an explicit choice.
  main?: string;
  plan: string;
  exec: string;
  pending: boolean;
};
export type ProviderProbe = {
  models: string[];
};
export type ProviderCommand = { type: "provider.manage" } & (
  | { action: "list" | "cleanup" }
  | {
      action: "probe";
      mode: "test" | "models";
      baseUrl: string;
      key: string;
    }
  | { action: "save"; name: string; baseUrl: string; key: string; id?: string }
  | { action: "refresh" | "remove"; id: string }
  | { action: "main"; main: string }
  | { action: "roles"; plan: string; exec: string }
);
export function providerUrl(raw: unknown): string | undefined {
  if (
    !shortText(raw, 512) ||
    /[?#\\\s\p{Cc}]/u.test(raw) ||
    !/^https?:\/\//i.test(raw)
  )
    return;
  try {
    const url = new URL(raw);
    if (
      url.username ||
      url.href.split("/")[2].includes("@") ||
      url.search ||
      url.hash ||
      !url.hostname ||
      (url.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
      return;
    return url.href.replace(/\/+$/, "");
  } catch {
    return;
  }
}
export function isProviderName(name: unknown): name is string {
  return (
    shortText(name, 28) && name === name.trim() && !/[\p{Cc}\p{Cf}]/u.test(name)
  );
}
export function isApiKey(x: unknown): x is string {
  return typeof x === "string" && /^[\x21-\x7e]{1,1024}$/.test(x);
}
export function isRole(x: unknown): x is string {
  return (
    x === "" ||
    (typeof x === "string" &&
      (x.startsWith("remote:") ? isRemoteRef(x) : isModelSelection({ id: x })))
  );
}
export function isProviderInfo(x: unknown): x is ProviderInfo {
  return (
    record(x) &&
    Object.keys(x).length === 4 &&
    isProviderId(x.id) &&
    isProviderName(x.name) &&
    typeof x.baseUrl === "string" &&
    providerUrl(x.baseUrl) === x.baseUrl &&
    Array.isArray(x.models) &&
    x.models.length > 0 &&
    x.models.length <= 1000 &&
    x.models.every(isRemoteModel) &&
    new Set(x.models).size === x.models.length
  );
}
export function isProviderSettings(x: unknown): x is ProviderSettings {
  return (
    record(x) &&
    (Object.hasOwn(x, "main")
      ? Object.keys(x).length === 5 && mainRef(x.main)
      : Object.keys(x).length === 4) &&
    typeof x.pending === "boolean" &&
    isRole(x.plan) &&
    isRole(x.exec) &&
    Array.isArray(x.providers) &&
    x.providers.length <= 12 &&
    x.providers.every(isProviderInfo) &&
    new Set(x.providers.map((p) => p.id)).size === x.providers.length
  );
}
export function isProviderProbe(x: unknown): x is ProviderProbe {
  return (
    record(x) &&
    Object.keys(x).length === 1 &&
    Array.isArray(x.models) &&
    x.models.length > 0 &&
    x.models.length <= 1000 &&
    x.models.every(isRemoteModel) &&
    new Set(x.models).size === x.models.length
  );
}
export function isProviderCommand(x: unknown): x is ProviderCommand {
  if (!record(x) || x.type !== "provider.manage") return false;
  const n = Object.keys(x).length;
  switch (x.action) {
    case "cleanup":
    case "list":
      return n === 2;
    case "probe":
      return (
        n === 5 &&
        (x.mode === "test" || x.mode === "models") &&
        !!providerUrl(x.baseUrl) &&
        isApiKey(x.key)
      );
    case "refresh":
    case "remove":
      return n === 3 && isProviderId(x.id);
    case "main":
      return n === 3 && mainRef(x.main);
    case "roles":
      return n === 4 && isRole(x.plan) && isRole(x.exec);
    case "save":
      return (
        n === (x.id === undefined ? 5 : 6) &&
        (x.id === undefined || isProviderId(x.id)) &&
        isProviderName(x.name) &&
        !!providerUrl(x.baseUrl) &&
        (isApiKey(x.key) || (x.id !== undefined && x.key === ""))
      );
    default:
      return false;
  }
}
