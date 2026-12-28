import {
  isDiagramCommand,
  type CoraxCommandResult,
  type DiagramCommand,
} from "@corax/protocol";
import { locate, snapshot } from "../orchestration/implementation.js";
import { evidence, fingerprint } from "./diagram-evidence.js";
import { renderDiagram } from "../orchestration/diagram-export.js";
import type { SessionEventSink } from "./session-state.js";
import { writeReport } from "../persistence/workflows.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { ApprovedFiles, checksum } from "../workspace/approved-files.js";
import { inspectArtifact } from "./inspect-artifact.js";
import { DiagramSources } from "./diagram-sources.js";
import { findSession } from "../persistence/find-session.js";

export class Diagrams {
  private readonly sources = new DiagramSources();
  release(sessionId?: string) {
    return this.sources.clear(sessionId);
  }
  cacheStats() {
    return this.sources.stats();
  }
  constructor(
    private workspace: string,
    private emit: SessionEventSink,
    private store?: PersistenceStore,
    private active?: (sessionId: string) => boolean,
    private render = renderDiagram,
  ) {}
  command(command: DiagramCommand, changesOnly = false): CoraxCommandResult {
    const fail = (code = "report_failed") => ({
      ok: false,
      error: { code, message: "Report unavailable" },
    });
    try {
      const { store } = this;
      if (!store || !isDiagramCommand(command)) return fail();
      const { sessionId } = command;
      const session = findSession(store, this.workspace, sessionId);
      if (!session) return fail();
      if (command.type === "workflow.inspect")
        return inspectArtifact(
          store,
          this.workspace,
          session.threadId,
          command,
        );
      const target = { id: sessionId, threadId: session.threadId };
      const { prior, previous, previousRoot, basis, snapshots, root } =
        evidence(store, sessionId, session.threadId, command);
      if (command.type === "diagram.generate") {
        if (!basis)
          return fail(command.nativeRange ? "evidence_stale" : "report_failed");
        if (
          basis.graph &&
          JSON.stringify(store.workflow?.(sessionId, basis.id)) !==
            JSON.stringify(basis.graph)
        )
          return fail("evidence_stale");
        if (
          changesOnly &&
          !basis.files.size &&
          !basis.graph?.artifacts.some((a) => a.action === "created")
        )
          return { ok: true, sessionId };
        let inputs: ApprovedFiles;
        try {
          inputs = new ApprovedFiles(this.workspace);
        } catch {
          return fail("evidence_stale");
        }
        const readsSource =
          command.files.length ||
          basis.graph?.artifacts.some((a) => a.action !== "unconfirmed");
        if (readsSource && checksum(inputs.identity) !== root)
          return fail("evidence_stale");
        const captured = new Map<string, string>();
        const report = snapshot(
          inputs,
          sessionId,
          basis,
          command.files,
          captured,
        );
        const existing = snapshots.get(fingerprint(report));
        if (!existing) {
          this.emit("diagram.created", target, report);
          if (root && captured.size && this.active?.(sessionId))
            this.sources.remember(report, root, captured);
        }
        if (command.nativeRange) {
          const { id, basis, createdAt } = existing ?? report;
          return {
            ok: true,
            sessionId,
            diagramSnapshot: { id, basis, createdAt },
          };
        }
        return { ok: true, sessionId };
      }
      if (!prior) return fail();
      if (command.type === "diagram.export") {
        if (!prior.actions.length) return fail();
        try {
          return {
            ok: true,
            sessionId,
            reportName: writeReport(
              store.path,
              command.format,
              this.render(prior, command.view, command.format),
            ),
          };
        } catch {
          // Only a verified snapshot can back the desktop's text alternative.
          return { ...fail(), sessionId };
        }
      }
      if (!prior.actions[command.node]) return fail();
      if (command.type === "diagram.diff")
        return this.sources.compare(
          this.workspace,
          command,
          prior,
          previous,
          root,
          previousRoot,
        );
      if (
        command.type === "diagram.source" ||
        command.decision === "accepted"
      ) {
        try {
          const inputs = new ApprovedFiles(this.workspace);
          if (checksum(inputs.identity) !== root) return fail("evidence_stale");
          const sourceLine = locate(inputs, prior, command.node);
          if (command.type === "diagram.source")
            return { ok: true, sessionId, sourceLine };
        } catch {
          return fail("evidence_stale");
        }
      }
      this.emit("diagram.reviewed", target, {
        id: prior.id,
        node: command.node,
        decision: command.decision,
      });
      return { ok: true, sessionId };
    } catch {
      return fail(
        command.type === "workflow.inspect"
          ? "evidence_stale"
          : "report_failed",
      );
    }
  }
}
