import type {
  ConversationActivity,
  ConversationUiState,
} from "../../app/conversation-state.js";
import type { Instance } from "./agent-projection.js";
import { instanceParents } from "./instance-parents.js";
import { staleReading } from "./instance-tree.js";

type Observed = Instance & {
  nativeReceipt: NonNullable<Instance["nativeReceipt"]>;
};
type NativeStep =
  | { kind: "tool"; seq: number; last: number; activity: ConversationActivity }
  | { kind: "child"; seq: number; instance: Observed; parentSeq?: number };
type NativeRun = { main: Observed; steps: NativeStep[] };

// Event order is not a dependency graph. Only the parent's pinned identity
// and a matching root turn establish a relationship, never the model name.
export function nativeFlow(c: ConversationUiState, connected: boolean) {
  const rows = (c.instances ?? []).filter(
    (x): x is Observed =>
      !!x.nativeReceipt &&
      !!x.thread &&
      !!x.turn &&
      !x.api &&
      (x.role === "main" || x.role === "child"),
  );
  const parents = instanceParents(rows);
  const groups = new Map<string, NativeRun>();
  const detached: Observed[] = [];
  for (const main of rows) {
    if (main.role === "main" && main.root === main.key)
      groups.set(main.key, { main, steps: [] });
  }
  for (const child of rows) {
    if (child.role !== "child") continue;
    const group = child.root && groups.get(child.root);
    const seq = child.nativeReceipt.start;
    if (
      !group ||
      seq <= group.main.nativeReceipt.start ||
      seq >= (group.main.nativeReceipt.end ?? Infinity)
    ) {
      detached.push(child);
      continue;
    }
    const parentSeq = parents.get(child.key)?.firstSeq;
    group.steps.push({ kind: "child", seq, instance: child, parentSeq });
  }
  for (const activity of c.activities) {
    const a = activity.execution;
    if (!a) continue;
    const group = groups.get(`main:${a.turnId}`);
    if (
      !group ||
      group.main.turn !== a.turnId ||
      a.firstSeq <= group.main.nativeReceipt.start ||
      a.statusSeq < a.firstSeq ||
      a.statusSeq >= (group.main.nativeReceipt.end ?? Infinity)
    )
      continue;
    const unconfirmed =
      a.tool.status === "running" &&
      (group.main.end || staleReading(group.main, connected));
    group.steps.push({
      kind: "tool",
      seq: a.firstSeq,
      last: a.statusSeq,
      activity: unconfirmed
        ? { ...activity, detail: "turnStateUnknown" }
        : activity,
    });
  }
  const runs = [...groups.values()].sort(
    (a, b) => b.main.nativeReceipt.start - a.main.nativeReceipt.start,
  );
  for (const run of runs) run.steps.sort((a, b) => a.seq - b.seq);
  return { runs, detached };
}
