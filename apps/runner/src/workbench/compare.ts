import type { ChangeSet, DeskResult, FileChange } from "@corax/protocol";
import { Git, hash, patchStats, safePath } from "./git.js";
import { redactSensitiveText } from "../security/redaction.js";

// Compare committed content only. Resolve both ends once, then use immutable IDs.
export function compare(
  git: Git,
  snapshot: ChangeSet,
  base: string,
): Extract<DeskResult, { kind: "compare" }> {
  const ref = base.startsWith("origin/")
    ? "refs/remotes/" + base
    : "refs/heads/" + base;
  const oid = git.run(["rev-parse", "--verify", ref + "^{commit}"]).trim();
  const head = snapshot.head;
  const ancestor = git.run(["merge-base", oid, head]).trim();
  const [behind, ahead] = git
    .run(["rev-list", "--left-right", "--count", oid + "..." + head])
    .trim()
    .split(/\s+/)
    .map(Number);
  const options = [
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--no-color",
    "--src-prefix=a/",
    "--dst-prefix=b/",
  ];
  const list = git
    .run([...options, "--name-status", "-z", ancestor, head, "--"])
    .split("\0");
  const patches = new Map<string, string>();
  for (const patch of git
    .run([...options, ancestor, head, "--"])
    .split(/(?=^diff --git )/m)) {
    const key = patch.split("\n", 1)[0];
    if (patches.has(key)) throw Error("desk_scope");
    patches.set(key, patch);
  }
  const files: FileChange[] = [];
  let remaining = 240000,
    partial = false;
  for (let i = 0; i < list.length - 1; i += 2) {
    if (files.length >= 80) {
      partial = true;
      break;
    }
    const path = list[i + 1];
    try {
      safePath(git.root, path);
      const patch = patches.get(`diff --git a/${path} b/${path}`);
      if (
        !patch ||
        patch.length > 65536 ||
        redactSensitiveText(patch, 65536) !== patch
      )
        throw Error("desk_scope");
      remaining -= Buffer.byteLength(JSON.stringify(patch));
      if (remaining < 0) {
        partial = true;
        break;
      }
      files.push({
        path,
        status: list[i],
        patch,
        digest: hash(patch),
        binary: /^Binary files /m.test(patch),
        ...patchStats(patch),
      });
    } catch {
      partial = true;
    }
  }
  return {
    kind: "compare",
    base,
    oid,
    ancestor,
    ahead,
    behind,
    changes: {
      head,
      branch: snapshot.branch,
      trees: [],
      version: hash(JSON.stringify([oid, head, ancestor, files])),
      files,
      partial,
    },
  };
}
