import type { ApiResponseReceipt, PlanStep } from "@corax/protocol";
import type { Profile } from "../domain/plan/admission.js";
export type StepInput = {
  step: PlanStep;
  files: { path: string; text: string }[];
};
export type Output = {
  summary: string;
  files: { path: string; text: string }[];
};
export type Steer = (
  text: string,
  beforeSend: () => void,
) => Promise<Exclude<import("@corax/protocol").SteeringStatus, "pending">>;
export type Bound = (
  identity: { nativeThread: string; nativeTurn: string } | { callId: string },
  steer?: Steer,
) => void;
export type ResponseSink = (receipt: ApiResponseReceipt) => void;
export interface HarnessAdapter {
  execute(
    input: StepInput,
    signal: AbortSignal,
    bound?: Bound,
    received?: ResponseSink,
  ): Promise<Output>;
}
export interface ModelProviderAdapter {
  generate(
    prompt: string,
    signal: AbortSignal,
    bound?: Bound,
    received?: ResponseSink,
  ): Promise<string>;
}
export type Binding = { profile: Profile; adapter: HarnessAdapter };
export class Retryable extends Error {}
