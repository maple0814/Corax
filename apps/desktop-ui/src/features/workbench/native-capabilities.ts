import {
  isAgentProfile,
  type AgentProfile,
  type WorkbenchCapability,
} from "@corax/protocol";
import type { TranslationKey } from "../../i18n/index.js";

// A provider profile belongs to the connected runtime, not to a conversation
// replay or the currently highlighted model in the picker.
export function currentCodexProfile(value: unknown, version?: string) {
  return isAgentProfile(value) &&
    value.runtime === "codex" &&
    (value.runtimeVersion === version || version === "unknown") &&
    /^\d+\.\d+\.\d+$/.test(value.runtimeVersion)
    ? value
    : undefined;
}

const displayed = [
  ["plan", "nativeFlowPlan"],
  ["stream", "nativeStream"],
  ["interrupt", "nativeInterrupt"],
  ["usage", "nativeUsage"],
  ["compression", "nativeCompression"],
  ["compact", "nativeCompact"],
  ["children", "nativeChildren"],
  ["history", "nativeHistory"],
] as const satisfies readonly (readonly [
  WorkbenchCapability,
  TranslationKey,
])[];

export function nativeCapabilities(profile: AgentProfile) {
  return displayed
    .filter(([capability]) => profile.capabilities.includes(capability))
    .map(([, label]) => label);
}
