import type { ContextSource } from "@corax/protocol";
import { prefix, separator } from "../security/history-visibility.js";

export type ContextReferences = Partial<
  Record<Exclude<ContextSource, "request">, string>
>;

// API/planning and older native versions retain the existing envelope contract.
export function referencePrompt(
  request: string,
  references: ContextReferences,
) {
  return Object.keys(references).length
    ? prefix + JSON.stringify(references) + separator + request
    : request;
}
