import { useState } from "react";
import type { CoraxCommandResult, DiagramCommand } from "@corax/protocol";
import type { DiagramApi } from "./ImplementationPanel.js";

type NodeCommand = Extract<
  DiagramCommand,
  { type: "diagram.source" | "diagram.review" | "diagram.diff" }
>;
type Failure = Pick<NodeCommand, "id" | "node"> & { stale: boolean };

// The panel owns pending requests across node and version switches. Source
// lines are returned only to the node view that initiated the lookup.
export function useDiagramActions(
  api: DiagramApi | undefined,
  sessionId?: string,
) {
  const [pending, lock] = useState(false);
  const [failures, setFailures] = useState<Failure[]>([]);
  function dismiss({ id, node }: Failure) {
    setFailures((old) => old.filter((f) => f.id !== id || f.node !== node));
  }
  async function run(command: NodeCommand) {
    if (!api || pending || command.sessionId !== sessionId) return;
    lock(true);
    let result: CoraxCommandResult | undefined;
    try {
      result = await api(command);
    } catch {
      // A missing reply cannot be treated as acceptance or retried here.
    } finally {
      lock(false);
    }
    const ok = result?.ok && result.sessionId === sessionId;
    const stale = result?.error?.code === "evidence_stale";
    if (command.type === "diagram.diff") {
      const diff = result?.sourceDiff;
      if (
        ok &&
        diff &&
        diff.id === command.id &&
        diff.previous === command.previous &&
        diff.node === command.node
      )
        return { diff };
      return {
        error: stale
          ? ("source_stale" as const)
          : result?.error?.code === "diff_limit"
            ? ("diagramDiffLimit" as const)
            : ("diagramDiffUnavailable" as const),
      };
    }
    if (command.type === "diagram.source") {
      if (ok && result?.sourceLine !== undefined)
        return { line: result.sourceLine };
      return {
        error: stale ? ("source_stale" as const) : ("diagramFailure" as const),
      };
    }
    const { id, node } = command;
    setFailures((old) => {
      const remaining = old.filter((f) => f.id !== id || f.node !== node);
      return ok ? remaining : [...remaining, { id, node, stale }].slice(-64);
    });
  }
  return { run, pending, failures, dismiss };
}

export type DiagramActions = ReturnType<typeof useDiagramActions>;
