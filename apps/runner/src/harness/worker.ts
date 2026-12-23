import type { PlanStep } from "@corax/protocol";
import type { Profile } from "../domain/plan/admission.js";
export type StepInput = {
  step: PlanStep;
  files: { path: string; text: string }[];
};
export type Output = {
  summary: string;
  files: { path: string; text: string }[];
};
export interface HarnessAdapter {
  execute(input: StepInput, signal: AbortSignal): Promise<Output>;
}
export interface ModelProviderAdapter {
  generate(prompt: string, signal: AbortSignal): Promise<string>;
}
export type Binding = { profile: Profile; adapter: HarnessAdapter };
export class Retryable extends Error {}
