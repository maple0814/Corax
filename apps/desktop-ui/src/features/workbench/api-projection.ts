import { remoteModel } from "@corax/protocol";
import {
  isApiObservation,
  isRemoteRef,
  type CoraxEvent,
  type ExecutorInfo,
  type RunFact,
} from "@corax/protocol";
import type { Instance } from "./agent-projection.js";

// The request alias, not a later service response, must agree with the ref.
export function recordedConnection(ref: unknown, model: unknown) {
  return isRemoteRef(ref) && remoteModel(ref) === model
    ? ref.slice(7, 43)
    : undefined;
}

// Only dispatch records the executor version. A created file's identity is
// unrelated and a later event cannot fill in a missing dispatch.
export function attemptConnection(
  old: Instance,
  fact: RunFact,
  profile?: ExecutorInfo,
) {
  if (fact.harness !== "api") return;
  if (fact.state !== "dispatch")
    return old.model === fact.model ? old.connectionId : undefined;
  if (
    profile?.harness !== "api" ||
    profile.model !== fact.model ||
    profile.version !== fact.identity
  )
    return;
  return recordedConnection(profile.ref, fact.model);
}

export function projectApiResponse(rows: Instance[], event: CoraxEvent) {
  if (!event.turnId || event.itemId || !isApiObservation(event.payload))
    return rows;
  const owner = rows.find((row) => row.key === "main:" + event.turnId);
  if (!owner?.api || owner.role !== "main" || owner.end || owner.apiReceipt)
    return rows;
  const receipt = event.payload;
  const tool = owner.handoffTool;
  if (tool) {
    if (
      !tool.verifiedAt ||
      event.seq <= tool.verifiedAt ||
      receipt.responses.length !== 2
    )
      return rows;
    // Older tool events have no first packet to compare against.
    const first = tool.firstResponse;
    const [start, end] = receipt.responses;
    if (
      first &&
      (start.model !== first.model ||
        end.model !== first.model ||
        start.usage?.input !== first.usage?.input ||
        start.usage?.output !== first.usage?.output ||
        start.usage?.total !== first.usage?.total ||
        start.usage?.cachedInput !== first.usage?.cachedInput ||
        start.usage?.reasoning !== first.usage?.reasoning ||
        start.usage?.window !== first.usage?.window)
    )
      return rows;
  } else if (receipt.responses.length !== 1) return rows;
  return rows.map((row) =>
    row === owner
      ? {
          ...row,
          apiReceipt: receipt,
          sampled: event.occurredAt,
          updated: event.occurredAt,
        }
      : row,
  );
}
