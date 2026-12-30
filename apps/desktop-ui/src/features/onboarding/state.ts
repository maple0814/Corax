import type { ProviderSettings } from "@corax/protocol";
export type Step = "welcome" | "api" | "local" | "model";
export type Progress = Step | "skipped" | "completed" | "deferred";
export type Stage = "checking" | "workbench" | Step;
export function configured(settings: ProviderSettings) {
  return Boolean(
    settings.providers.length ||
    settings.localProviders?.length ||
    settings.local,
  );
}
export function initialStage(
  saved: Progress | undefined,
  settings: ProviderSettings,
): Stage {
  if (saved === "skipped" || saved === "completed" || saved === "deferred")
    return "workbench";
  if (configured(settings)) return saved ? "model" : "workbench";
  return saved === "api" || saved === "local" ? saved : "welcome";
}
const key = "corax.desktop.onboarding.v1";
const isolated =
  import.meta.env?.DEV && import.meta.env.VITE_CORAX_WINDOW_TEST === "1";
export function loadProgress(): Progress | undefined {
  try {
    const raw = isolated ? null : window.localStorage.getItem(key);
    if (
      raw &&
      raw.length <= 16 &&
      (raw === "welcome" ||
        raw === "api" ||
        raw === "local" ||
        raw === "model" ||
        raw === "skipped" ||
        raw === "completed" ||
        raw === "deferred")
    )
      return raw;
  } catch {
    /* A missing marker never establishes a configured connection. */
  }
}
export function storeProgress(progress: Progress) {
  try {
    if (!isolated) window.localStorage.setItem(key, progress);
    return true;
  } catch {
    return false;
  }
}
