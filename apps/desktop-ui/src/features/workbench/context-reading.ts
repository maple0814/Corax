import type { Instance } from "./agent-projection.js";
import { staleReading, visibleWindow } from "./instance-tree.js";

// The assembly estimate and API receipts have separate provenance. Neither
// can stand in for native usage or supply a missing window denominator.
export function contextReading(item: Instance, connected: boolean) {
  if (item.compacted) {
    const awaiting =
      connected &&
      !item.end &&
      (item.state === "running" || item.state === "stopping");
    return {
      label: awaiting ? "contextCompacted" : "contextCompactedNoSample",
      sampled: item.sampled,
      timeLabel: "contextCompactTime",
    } as const;
  }
  if (!item.usage) {
    return {
      label: staleReading(item, connected)
        ? "contextStaleUnavailable"
        : item.context
          ? "contextEstimate"
          : item.fact
            ? "usageNotReported"
            : "contextUnrecorded",
    } as const;
  }
  const window = visibleWindow(item, connected);
  return {
    label: staleReading(item, connected)
      ? "contextStale"
      : item.usage.window === null
        ? "contextWindowMissing"
        : window
          ? "contextNative"
          : "contextWindowConflict",
    usage: item.usage,
    window,
    sampled: item.sampled,
    timeLabel: "contextSampleTime",
  } as const;
}
