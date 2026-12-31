import type { ProviderTransport } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
export const presets = {
  compatible: { name: "", baseUrl: "", mark: "api" },
  anthropic: {
    name: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    mark: "claude",
  },
  gemini: {
    name: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    mark: "gemini",
  },
  xai: { name: "xAI Grok", baseUrl: "https://api.x.ai/v1", mark: "grok" },
} as const;
export type Preset = ProviderTransport | "compatible";
export function transportLabel(t: Localized["t"], value?: Preset) {
  switch (value) {
    case "anthropic":
      return t("transportAnthropic");
    case "gemini":
      return t("transportGemini");
    case "xai":
      return t("transportGrok");
    default:
      return t("transportCompatible");
  }
}
