import { runtimeNames } from "@corax/protocol";
import type { Text } from "../../app/workbench.js";
import type { Instance } from "./agent-projection.js";
import { staleReading } from "./instance-tree.js";
import { attemptFactLabel } from "./workflow-attempts.js";

export function instanceStatus(t: Text, item: Instance, connected: boolean) {
  if (staleReading(item, connected)) return t("instance_unknown");
  if (item.state === "waiting" && item.fact)
    return t(item.dispatchIndex ? "stepAwaitingBinding" : "stepQueued");
  if (item.state === "stopping" && item.stopRequest)
    return attemptFactLabel(t, item.stopRequest);
  return t(`instance_${item.state}`);
}

export function instanceModel(row: Instance, peers: readonly Instance[] = []) {
  const recipient = row.recipient;
  if (recipient?.source === "api" && recipient.agent && recipient.stationName)
    return [
      runtimeNames[recipient.agent],
      recipient.model,
      recipient.stationName,
    ].join(" · ");
  const model = row.model || "—";
  if (!row.api)
    return (row.nativeReceipt || recipient?.source === "native") &&
      row.role === "main"
      ? `Codex · ${model}`
      : model;
  const id = row.connectionId;
  if (!id) return `API · ${model}`;
  const prefix = id.slice(0, 8);
  const collision = peers.some(
    (x) => x.connectionId !== id && x.connectionId?.startsWith(prefix),
  );
  return `API [${collision ? id : prefix}] · ${model}`;
}

export function instanceLabel(
  row: Instance,
  detached: boolean,
  t: Text,
  peers?: readonly Instance[],
) {
  const { firstSeq, fact, thread, turn } = row;
  return [
    firstSeq && t("instanceFirstEvent").replace("{number}", String(firstSeq)),
    fact?.stepId,
    fact?.attempt &&
      t("workflowAttempt").replace("{number}", String(fact.attempt)),
    detached && t("instanceDetached"),
    row.role === "child"
      ? t(
          row.source === "native_subagent"
            ? "agentSourceNativeChild"
            : "agentSourceUnknown",
        )
      : t(`instance_${row.role}`),
    instanceModel(row, peers),
    !fact && (thread?.slice(-8) ?? turn?.slice(-8)),
  ]
    .filter(Boolean)
    .join(" · ");
}
