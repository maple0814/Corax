import type { Implementation, SourceDiffRequest } from "@corax/protocol";
import { locate } from "../orchestration/implementation.js";
import { sourceDiff } from "../orchestration/source-diff.js";
import { ApprovedFiles, checksum } from "../workspace/approved-files.js";
import { fingerprint } from "./diagram-evidence.js";

type Capture = {
  sessionId: string;
  id: string;
  root: string;
  fingerprint: string;
  files: ReadonlyMap<string, string>;
};

// Per-workspace, process-local only. Retain at most four snapshots of the
// inputs already read by the static analyser, never load an old path on demand.
export class DiagramSources {
  private captures: Capture[] = [];

  remember(
    report: Implementation,
    root: string,
    files: ReadonlyMap<string, string>,
  ) {
    this.captures.push({
      sessionId: report.sessionId,
      id: report.id,
      root,
      fingerprint: fingerprint(report),
      files,
    });
    if (this.captures.length > 4) this.captures.shift();
  }
  clear(sessionId?: string): number {
    const before = this.captures.length;
    this.captures = sessionId
      ? this.captures.filter((c) => c.sessionId !== sessionId)
      : [];
    return before - this.captures.length;
  }
  stats() {
    return {
      entries: this.captures.length,
      bytes: this.captures.reduce(
        (total, capture) =>
          total +
          [...capture.files.values()].reduce(
            (size, value) => size + Buffer.byteLength(value, "utf8"),
            0,
          ),
        0,
      ),
    };
  }
  compare(
    workspace: string,
    request: SourceDiffRequest,
    report: Implementation,
    previous: Implementation | undefined,
    root?: string,
    previousRoot?: string,
  ) {
    const unavailable = (code: string) => ({
      ok: false,
      error: { code, message: "Source comparison unavailable" },
    });
    const { sessionId, node } = request;
    if (!previous || previous.id !== request.previous)
      return unavailable("diff_unavailable");
    if (!root || root !== previousRoot) return unavailable("evidence_stale");
    const file = report.files[report.actions[node].file];
    const baseline = previous.files.find((f) => f.path === file.path);
    if (baseline && baseline.directoryDigest !== file.directoryDigest)
      return unavailable("evidence_stale");
    const saved = (version: Implementation) =>
      this.captures
        .find(
          (c) =>
            c.sessionId === sessionId &&
            c.id === version.id &&
            c.root === root &&
            c.fingerprint === fingerprint(version),
        )
        ?.files.get(file.path);
    const before = saved(previous),
      after = saved(report);
    if (before === undefined || after === undefined)
      return unavailable("diff_unavailable");
    try {
      const inputs = new ApprovedFiles(workspace);
      if (
        checksum(inputs.identity) !== root ||
        checksum(after) !== file.digest ||
        checksum(before) !== baseline?.digest
      )
        return unavailable("evidence_stale");
      locate(inputs, report, node);
      return {
        ok: true,
        sessionId,
        sourceDiff: sourceDiff(request, before, after),
      };
    } catch (error) {
      return unavailable(
        error instanceof Error && error.message === "diff_limit"
          ? "diff_limit"
          : "evidence_stale",
      );
    }
  }
}
