import {
  isApiResponseReceipt,
  type ApiResponseReceipt,
  type CoraxEvent,
} from "@corax/protocol";
import type { Instance } from "../workbench/agent-projection.js";

export type Segment = { at: number; text: string };
export type Sampling = {
  item: string;
  model?: string;
  segments: Segment[];
  provisional?: ApiResponseReceipt;
};
export const sampleLifetime = 3000;
function append<T extends { at: number }>(past: T[] | undefined, point: T) {
  const last = past?.at(-1);
  if (
    !past ||
    !last ||
    point.at < last.at ||
    point.at - last.at > sampleLifetime
  )
    return [point];
  return [
    ...past.filter((p) => point.at - p.at <= sampleLifetime).slice(-127),
    point,
  ];
}
export function sampleDelta(
  before: Sampling | undefined,
  row: Instance,
  event: CoraxEvent,
): Sampling | undefined {
  const { delta, apiSample, publicProgress } = event.payload;
  if (
    !event.itemId ||
    typeof delta !== "string" ||
    !delta ||
    publicProgress ||
    row.end ||
    row.apiReceipt ||
    (row.api &&
      (!row.connectionId || (row.handoffTool && !row.handoffTool.verifiedAt)))
  )
    return before;
  const at = Date.parse(event.occurredAt);
  const receipt =
    row.api && isApiResponseReceipt(apiSample) && apiSample.usage
      ? apiSample
      : undefined;
  const previous = before?.item === event.itemId ? before : undefined;
  const model = receipt?.model ?? previous?.model ?? row.model;
  const prior = previous?.model === model ? previous : undefined;
  let segments = append(prior?.segments, { at, text: delta.slice(-8192) });
  let size = 0;
  for (let i = segments.length - 1; i >= 0; i--) {
    size += segments[i].text.length;
    if (size > 8192) {
      segments = segments.slice(i + 1);
      break;
    }
  }
  return {
    item: event.itemId,
    model,
    segments,
    provisional: receipt ?? prior?.provisional,
  };
}
