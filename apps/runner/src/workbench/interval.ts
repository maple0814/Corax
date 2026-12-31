import type { ChangeSet, FileChange } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { sourceDiff } from "../orchestration/source-diff.js";
import { hash, safePath } from "./git.js";

// Keep dirty file preimages only in this Runner. Never reconstruct an unknown
// preimage by substituting HEAD, and never put entire files in the journal.
export type Baseline = { changes: ChangeSet; contents: Map<string, string> };
function read(root: string, path: string, expected?: string) {
  const bytes = safePath(root, path);
  const digest = hash(bytes ?? "\0missing");
  if (
    (expected && digest !== expected) ||
    (bytes && (bytes.length > 65536 || bytes.includes(0)))
  )
    throw Error("desk_limit");
  const text = bytes
    ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
    : "";
  if (redactSensitiveText(text, 65536) !== text) throw Error("desk_scope");
  return { digest, text };
}
export function baseline(root: string, changes: ChangeSet): Baseline {
  const contents = new Map<string, string>();
  let remaining = 256 * 1024;
  for (const f of changes.files) {
    if (f.binary || f.prior || !remaining) continue;
    try {
      const { text } = read(root, f.path, f.digest);
      const size = Buffer.byteLength(text);
      if (size <= remaining) {
        contents.set(f.path, text);
        remaining -= size;
      }
    } catch {
      continue;
    }
  }
  return { changes, contents };
}
export function interval(
  root: string,
  base: Baseline,
  after: ChangeSet,
): ChangeSet {
  const before = base.changes;
  const files: FileChange[] = [];
  let partial = before.partial || after.partial;
  const old = new Map(before.files.map((f) => [f.path, f]));
  const current = new Map(after.files.map((f) => [f.path, f]));
  let remaining = 240000;
  for (const path of new Set([...current.keys(), ...old.keys()])) {
    const prev = old.get(path),
      next = current.get(path);
    if (prev && prev.digest === next?.digest) continue;
    if (files.length >= 80) {
      partial = true;
      break;
    }
    let row = next;
    if (!prev && before.partial) {
      partial = true;
      continue;
    }
    if (prev) {
      try {
        const prior = base.contents.get(path);
        if (prior === undefined || next?.prior) throw Error("desk_unavailable");
        const { digest, text } = read(root, path, next?.digest);
        const { changes } = sourceDiff(
          {
            type: "diagram.diff",
            id: "after",
            previous: "before",
            sessionId: "review",
            node: 0,
          },
          prior,
          text,
        );
        let added = 0,
          removed = 0;
        const patch = changes
          .map((c) => {
            const add = c.kind === "add";
            const oldLine = add ? c.line - added + removed - 1 : c.line;
            const newLine = add ? c.line : c.line - removed + added - 1;
            if (add) added++;
            else removed++;
            return `@@ -${oldLine},${add ? 0 : 1} +${newLine},${add ? 1 : 0} @@\n${add ? "+" : "-"}${c.text}${c.ending ? "" : "\n\\ No newline at end of file"}`;
          })
          .join("\n");
        row = {
          path,
          digest,
          status: " M",
          added,
          removed,
          patch,
          binary: false,
        };
      } catch {
        partial = true;
        row = next ? { ...next, added: 0, removed: 0, patch: "" } : undefined;
      }
    }
    if (!row) continue;
    remaining -= Buffer.byteLength(JSON.stringify(row));
    if (remaining < 0) {
      partial = true;
      break;
    }
    files.push(row);
  }
  return {
    ...after,
    files,
    partial,
    version: hash(JSON.stringify([before.version, after.version, files])),
  };
}
