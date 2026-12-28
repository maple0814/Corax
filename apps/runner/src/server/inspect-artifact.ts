import {
  isRunFact,
  isWorkflowGraph,
  type CoraxCommandResult,
  type Inspection,
  type InspectRequest,
  type WorkflowGraph,
} from "@corax/protocol";
import type { PersistenceStore } from "../persistence/store-port.js";
import { ApprovedFiles, checksum } from "../workspace/approved-files.js";

// A present-day observation is not a historical receipt. Never reissue the
// write, change the graph or disclose the file's contents/actual digest.
export function inspectArtifact(
  store: PersistenceStore,
  workspace: string,
  threadId: string,
  request: InspectRequest,
): CoraxCommandResult {
  const { sessionId, runId, index, hash } = request;
  const stale = {
    ok: false,
    error: {
      code: "evidence_stale",
      message: "Cannot verify workflow evidence",
    },
  };
  let cursor = 0,
    identity: string | undefined,
    graph: WorkflowGraph | undefined;
  for (let page = 0; page < 128; page++) {
    const data = store.listEvents(sessionId, cursor);
    for (const e of data.events) {
      if (
        e.sessionId !== sessionId ||
        e.threadId !== threadId ||
        e.seq <= cursor
      )
        return stale;
      cursor = e.seq;
      const p = e.payload;
      if (p.runId !== runId) continue;
      if (e.type === "run.fact") {
        if (!isRunFact(p) || p.hash !== hash || graph) return stale;
        if (p.state === "started") {
          if (identity || !p.identity || p.index !== 1) return stale;
          identity = p.identity;
        }
      }
      if (e.type === "workflow.graph") {
        if (!isWorkflowGraph(p) || graph || !identity || p.hash !== hash)
          return stale;
        graph = p;
      }
    }
    if (!data.hasMore) break;
    if (page === 127) return stale;
  }
  if (
    !identity ||
    !graph ||
    JSON.stringify(store.workflow?.(sessionId, runId)) !== JSON.stringify(graph)
  )
    return stale;
  const artifact = graph.artifacts.find(
    (a) => a.index === index && a.action === "unconfirmed",
  );
  if (!artifact) return stale;
  const files = new ApprovedFiles(workspace, identity);
  let state: Inspection["state"];
  try {
    files.check();
  } catch {
    return stale;
  }
  try {
    const { text } = files.read(artifact.file);
    state = checksum(text) === artifact.sha256 ? "matches" : "differs";
  } catch (error) {
    state =
      (error as NodeJS.ErrnoException)?.code === "ENOENT"
        ? "missing"
        : "unavailable";
  }
  try {
    files.check();
  } catch {
    return stale;
  }
  return {
    ok: true,
    sessionId,
    inspection: {
      runId,
      index,
      hash,
      state,
      observedAt: new Date().toISOString(),
    },
  };
}
