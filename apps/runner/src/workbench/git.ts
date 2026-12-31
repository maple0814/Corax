import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync, existsSync, lstatSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import type { ChangeSet, FileChange, WorkEnvironment } from "@corax/protocol";
import { validMaterialName } from "@corax/protocol";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";
import { redactSensitiveText } from "../security/redaction.js";
export const hash = (input: string | Buffer) =>
  createHash("sha256").update(input).digest("hex");
export function safePath(root: string, p: string) {
  if (
    !p ||
    p.length > 1024 ||
    !p.split("/").every(validMaterialName) ||
    redactSensitiveText(p) !== p
  )
    throw Error("desk_scope");
  const full = resolve(root, p);
  let parent = dirname(full);
  while (!existsSync(parent) && parent !== dirname(parent))
    parent = dirname(parent);
  if (realpathSync(parent) !== parent) throw Error("desk_scope");
  const stat = lstatSync(full, { throwIfNoEntry: false });
  if (!stat) return;
  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size > 4 * 1024 * 1024 ||
    realpathSync(full) !== full
  )
    throw Error("desk_scope");
  return readFileSync(full);
}
export class Git {
  constructor(
    readonly root: string,
    private assets?: RunnerAssetRegistry,
  ) {}
  run(args: string[], tool: "git" | "gh" = "git", network = false) {
    const env: NodeJS.ProcessEnv = {
      GIT_TERMINAL_PROMPT: "0",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_LITERAL_PATHSPECS: "1",
      GH_PROMPT_DISABLED: "1",
      LC_ALL: "C",
    };
    for (const key of [
      "PATH",
      "HOME",
      "SystemRoot",
      "USERPROFILE",
      "LOCALAPPDATA",
      "APPDATA",
      "TMPDIR",
      "TEMP",
    ])
      if (process.env[key]) env[key] = process.env[key];
    const settle = this.assets?.planGitProcess?.(tool);
    if (this.assets && !settle) throw Error("desk_unavailable");
    const result = spawnSync(
      tool,
      tool === "git"
        ? ["-c", "core.fsmonitor=false", "-c", "core.quotePath=false", ...args]
        : args,
      {
        cwd: this.root,
        env,
        windowsHide: true,
        shell: false,
        timeout: network ? 20000 : 5000,
        maxBuffer: 2 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    settle?.("removed", { pid: result.pid ?? null, exit: result.status });
    if (result.error || result.status !== 0)
      throw Error(network ? "desk_unknown" : "desk_unavailable");
    return new TextDecoder("utf-8", { fatal: true }).decode(result.stdout);
  }
  read(layer?: import("@corax/protocol").Layer): ChangeSet {
    if (
      !existsSync(join(this.root, ".git")) ||
      realpathSync(this.root) !== this.root ||
      realpathSync(this.run(["rev-parse", "--show-toplevel"]).trimEnd()) !==
        this.root
    )
      throw Error("desk_scope");
    const head = this.run(["rev-parse", "--verify", "HEAD"]).trim();
    const branch = this.run(["branch", "--show-current"]).trim();
    const trees: WorkEnvironment[] = [];
    for (const block of this.run([
      "worktree",
      "list",
      "--porcelain",
      "-z",
    ]).split("\0\0")) {
      const [path, oid, ref] = block.split("\0");
      if (!path?.startsWith("worktree ") || !oid?.startsWith("HEAD ")) continue;
      trees.push({
        path: path.slice(9),
        head: oid.slice(5),
        branch: ref?.startsWith("branch refs/heads/") ? ref.slice(18) : "",
      });
    }
    const status = this.run([
      "status",
      "--porcelain=v1",
      "--untracked-files=all",
      "-z",
    ]);
    const index = this.run(["ls-files", "--stage", "-z"]);
    // One bounded patch read, independent of the number of dirty files.
    const patches = new Map<string, string>();
    let incomplete = false;
    if (status) {
      try {
        const diff = this.run([
          "diff",
          "--no-color",
          "--no-ext-diff",
          "--no-textconv",
          "--src-prefix=a/",
          "--dst-prefix=b/",
          "--find-renames",
          ...(layer === "staged"
            ? ["--cached", head]
            : layer === "unstaged"
              ? []
              : [head]),
          "--",
        ]);
        for (const patch of diff.split(/(?=^diff --git )/m)) {
          const key = patch.split("\n", 1)[0];
          if (patches.has(key)) throw Error("desk_scope");
          patches.set(key, patch);
        }
      } catch {
        incomplete = true;
        patches.clear();
      }
    }
    const lines = status.split("\0");
    const files: FileChange[] = [];
    let partial = incomplete,
      remaining = 240000;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const code = line.slice(0, 2),
        path = line.slice(3),
        prior = /[RC]/.test(code) ? lines[++i] : undefined;
      if (
        (layer === "staged" && (code[0] === " " || code === "??")) ||
        (layer === "unstaged" && code[1] === " ")
      )
        continue;
      if (files.length === 80) {
        partial = true;
        break;
      }
      try {
        const data = safePath(this.root, path);
        if (prior) safePath(this.root, prior);
        const digest = data ? hash(data) : hash("\0missing");
        let binary = layer !== "staged" && !!data?.includes(0);
        let patch = "";
        if (!binary && code === "??") {
          const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
          patch = !text
            ? "@@ -0,0 +0,0 @@"
            : `@@ -0,0 +1,${text.replace(/\n$/, "").split("\n").length} @@\n` +
              text
                .replace(/\n$/, "")
                .split("\n")
                .map((s) => "+" + s)
                .join("\n");
        } else if (!binary) {
          patch = patches.get(`diff --git a/${prior ?? path} b/${path}`) ?? "";
          if (!patch) partial = true;
          binary = /^Binary files /m.test(patch);
        }
        if (redactSensitiveText(patch, Number.MAX_SAFE_INTEGER) !== patch)
          throw Error("desk_scope");
        if (
          patch.length > 65536 ||
          Buffer.byteLength(JSON.stringify(patch)) > remaining
        ) {
          partial = true;
          patch = "";
        }
        remaining -= Buffer.byteLength(JSON.stringify(patch));
        const { added, removed } = patchStats(patch);
        files.push({
          path,
          status: code,
          prior,
          digest,
          patch,
          binary,
          added,
          removed,
        });
      } catch {
        partial = true;
      }
    }
    return {
      head,
      branch,
      trees,
      files,
      partial,
      version: hash(
        JSON.stringify([this.root, head, branch, trees, status, index, files]),
      ),
    };
  }
}

export function patchStats(patch: string) {
  const start = patch.search(/^@@ /m);
  const body = start < 0 ? "" : patch.slice(start);
  return {
    added: body.match(/^\+/gm)?.length ?? 0,
    removed: body.match(/^-/gm)?.length ?? 0,
  };
}
