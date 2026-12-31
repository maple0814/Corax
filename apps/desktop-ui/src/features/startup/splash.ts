import { fadeStart } from "./signature.js";

export type SplashPhase = "writing" | "holding" | "finished";

export function advanceSplash(
  phase: SplashPhase,
  event: "written" | "finish",
): SplashPhase {
  if (event === "finish") return "finished";
  return phase === "writing" ? "holding" : phase;
}

export function displayPhase(phase: SplashPhase, painted: boolean) {
  return phase === "holding" && painted ? "dismissing" : phase;
}

// WebView2 can pause while importing the workbench. Resume at the next stroke.
export function advanceInk(elapsed: number, delta: number) {
  return Math.min(fadeStart, elapsed + Math.min(50, Math.max(0, delta)));
}

// Hidden WebViews can suspend both animation frames and animationend.
export const timeoutMs = {
  writing: fadeStart + 2000,
  holding: 5000,
  dismissing: 1200,
};
