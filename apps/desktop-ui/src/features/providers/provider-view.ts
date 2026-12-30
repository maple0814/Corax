import type {
  ModelOption,
  ProviderCommand,
  ProviderDiscovery,
  ProviderSettings,
  ProviderProbe,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
import type { AgentAuthRequest } from "./CodexAuthPanel.js";
export type ProviderProps = Localized & {
  models?: ModelOption[];
  providers?: ProviderSettings;
  providerDiscovery?: ProviderDiscovery;
  openSetup?: () => void;
  apiEnabled?: boolean;
  manageProvider?: (command: ProviderCommand) => Promise<boolean>;
  probeProvider?: (
    command: Extract<ProviderCommand, { action: "probe" }>,
  ) => Promise<
    { ok: true; probe: ProviderProbe } | { ok: false; error: TranslationKey }
  >;
  providerError?: TranslationKey;
  providerBusy?: boolean;
  agentAuth?: AgentAuthRequest;
  agentAuthScope?: string;
  agentAuthLocked?: boolean;
};

export type RunProvider = (
  command: ProviderCommand,
  success?: TranslationKey,
) => Promise<boolean>;
export type ProbeState =
  | { state: "idle" }
  | { state: "pending"; mode: "test" | "models" }
  | { state: "success"; mode: "test" | "models" }
  | { state: "error"; error: TranslationKey };
