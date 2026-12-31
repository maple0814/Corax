import { compare } from "./compare.js";
import { baseline, interval, type Baseline } from "./interval.js";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { existsSync, realpathSync, lstatSync } from "node:fs";
import {
  isChanges,
  isTreeList,
  type TreeList,
  type Revision,
  type DeskResult,
} from "@corax/protocol";
import type { DeskRecords } from "../persistence/desk-records.js";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";
import { redactSensitiveText } from "../security/redaction.js";
import { Git, hash, safePath } from "./git.js";
function branch(s: string) {
  return (
    /^[a-zA-Z0-9][\w./-]{0,95}$/.test(s) &&
    !s.includes("..") &&
    !s.includes("//") &&
    !s.endsWith(".") &&
    !s.endsWith("/") &&
    !s.endsWith(".lock")
  );
}
export class Repository {
  private git: Git;
  private pending?: {
    digest: string;
    expires: number;
    revision: Revision;
    summary: string;
  };
  constructor(
    private root: string,
    private db?: DeskRecords,
    assets?: RunnerAssetRegistry,
  ) {
    this.git = new Git(root, assets);
  }
  compare(base: string) {
    if (!branch(base) || redactSensitiveText(base) !== base)
      throw Error("desk_scope");
    return compare(this.git, this.review(), base);
  }
  layer(layer: import("@corax/protocol").Layer) {
    const before = this.review();
    const changes = this.git.read(layer);
    if (this.review().version !== before.version) throw Error("desk_conflict");
    return { ...changes, version: before.version };
  }
  private starts = new Map<string, Baseline>();
  private first = new Map<string, Baseline>();
  review() {
    return this.git.read();
  }
  worktrees(): TreeList {
    const snapshot = this.review();
    const common = realpathSync(
      this.git
        .run(["rev-parse", "--path-format=absolute", "--git-common-dir"])
        .trimEnd(),
    );
    const trees = snapshot.trees.flatMap((tree) => {
      try {
        if (!lstatSync(tree.path).isDirectory()) return [];
        const path = realpathSync(tree.path);
        if (path !== join(tree.path) || !existsSync(join(path, ".git")))
          return [];
        return [{ ...tree, path }];
      } catch {
        return [];
      }
    });
    const list = {
      kind: "trees" as const,
      root: this.root,
      repository: hash(common),
      trees,
      version: snapshot.version,
      dirty: snapshot.partial || snapshot.files.length > 0,
    };
    const current = trees.find((t) => t.path === this.root);
    if (
      !isTreeList(list) ||
      current?.head !== snapshot.head ||
      current.branch !== snapshot.branch
    )
      throw Error("desk_conflict");
    return list;
  }
  inspect(group?: string, turn?: string, original = false) {
    if (!group) return this.review();
    const saved = this.db?.get(
      group,
      original ? "baseline" : turn ? "turn:" + turn : "changes",
    )?.changes;
    if (!isChanges(saved)) throw Error("desk_unavailable");
    return saved;
  }
  capture(group: string, turn?: string) {
    if (!this.db) return;
    try {
      if (!turn) {
        this.starts.delete(group);
        if (this.db.get(group, "changes")?.changes)
          this.db.set(group, "changes", { unavailable: true });
        if (!existsSync(join(this.root, ".git"))) return;
        if (this.starts.size >= 16)
          this.starts.delete(this.starts.keys().next().value!);
        this.starts.set(group, baseline(this.root, this.review()));
        return;
      }
      const before = this.starts.get(group);
      this.starts.delete(group);
      if (!before) return;
      const after = this.review();
      if (
        before.changes.head !== after.head ||
        before.changes.branch !== after.branch
      )
        return;
      const changes = interval(this.root, before, after);
      const stat = {
        turn,
        count: changes.files.length,
        partial: changes.partial,
        added: changes.files.reduce((n, f) => n + f.added, 0),
        removed: changes.files.reduce((n, f) => n + f.removed, 0),
      };
      this.db.set(group, "turn:" + turn, { changes, stat }, 0);
      const stored = this.db.get(group, "baseline")?.changes;
      if (!stored) {
        this.db.set(group, "baseline", { changes: before.changes }, 0);
        if (this.first.size >= 16)
          this.first.delete(this.first.keys().next().value!);
        this.first.set(group, before);
      }
      const first =
        this.first.get(group) ??
        (isChanges(stored)
          ? { changes: stored, contents: new Map<string, string>() }
          : before);
      if (
        first.changes.head === after.head &&
        first.changes.branch === after.branch
      )
        this.db.set(group, "changes", {
          changes:
            first === before ? changes : interval(this.root, first, after),
        });
    } catch {
      this.starts.delete(group);
    }
  }
  private check(revision: Revision) {
    const { action, version, paths, argument } = revision;
    const current = this.review();
    if (current.version !== version) throw Error("desk_conflict");
    if (redactSensitiveText(argument) !== argument || /[\r\n]/.test(argument))
      throw Error("desk_scope");
    // The preview may omit sensitive or oversized paths, including a conflict.
    if (this.git.run(["ls-files", "--unmerged", "-z"]))
      throw Error("desk_unmerged");
    const files = paths.map((p) => {
      const found = current.files.find((f) => f.path === p);
      if (
        !found ||
        found.prior ||
        found.status.includes("U") ||
        (!found.binary &&
          !found.patch &&
          action !== "unstage" &&
          action !== "stage")
      )
        throw Error("desk_scope");
      return found;
    });
    if (
      action === "stage" &&
      files.some(
        (f) =>
          f.status[1] === " " || (!f.binary && !f.patch && f.status[0] === " "),
      )
    )
      throw Error("desk_scope");
    if (
      action === "unstage" &&
      files.some((f) => f.status[0] === " " || f.status === "??")
    )
      throw Error("desk_scope");
    const local = ["stage", "unstage", "commit", "restore"].includes(action);
    if (local !== !!paths.length) throw Error("desk_invalid");
    if (
      action === "restore" &&
      files.some((f) => f.status !== " M" || f.binary || !f.patch)
    )
      throw Error("desk_scope");
    if (action === "restore") {
      const group = revision.source?.group;
      const base = group && this.db?.get(group, "baseline")?.changes;
      const observed = group && this.db?.get(group, "changes")?.changes;
      // Restoring HEAD is lossless only if the path was clean at the baseline
      // and no work after the observed turn would be discarded.
      if (
        !isChanges(base) ||
        !isChanges(observed) ||
        base.partial ||
        observed.partial ||
        [base, observed].some(
          (s) => s.head !== current.head || s.branch !== current.branch,
        ) ||
        files.some(
          (f) =>
            base.files.some((b) => b.path === f.path || b.prior === f.path) ||
            !observed.files.some(
              (o) => o.path === f.path && o.digest === f.digest,
            ),
        )
      )
        throw Error("desk_protected");
    }
    if (
      action === "commit" &&
      (!argument.trim() ||
        files.some((f) => f.status === "??" || f.status.trim().length > 1))
    )
      throw Error("desk_scope");
    if (
      action === "merge" &&
      (!branch(argument) ||
        !current.trees.some(
          (t) => t.branch === argument && t.path !== this.root,
        ) ||
        current.partial ||
        current.files.length)
    )
      throw Error("desk_conflict");
    if (action === "merge") {
      const tip = current.trees.find((t) => t.branch === argument)!.head;
      if (
        !current.branch ||
        tip === current.head ||
        this.git.run(["merge-base", current.head, tip]).trim() !== current.head
      )
        throw Error("desk_diverged");
    }
    let target = "",
      remoteBase = "";
    if (action === "worktree") {
      if (!branch(argument) || argument.includes("/"))
        throw Error("desk_scope");
      target = join(dirname(this.root), basename(this.root) + "-" + argument);
      if (
        lstatSync(target, { throwIfNoEntry: false }) ||
        current.trees.some((t) => t.branch === argument) ||
        this.git.run(["branch", "--list", argument]).trim()
      )
        throw Error("desk_conflict");
    }
    if (action === "push" || action === "pr") {
      if (!branch(current.branch) || (action === "pr" && !branch(argument)))
        throw Error("desk_scope");
      target = this.git
        .run(["remote", "get-url", "--push", "--all", "origin"])
        .trim();
      if (target.includes("\n")) throw Error("desk_scope");
      if (!/^(https:\/\/[a-z0-9.-]+\/|git@[a-z0-9.-]+:)[\w./-]+$/i.test(target))
        throw Error("desk_scope");
      if (
        action === "pr" &&
        this.git.run(["remote", "get-url", "origin"]).trim() !== target
      )
        throw Error("desk_scope");
      if (action === "pr") {
        if (argument === current.branch) throw Error("desk_scope");
        const refs = this.git
          .run(
            [
              "ls-remote",
              "--heads",
              "origin",
              "refs/heads/" + current.branch,
              "refs/heads/" + argument,
            ],
            "git",
            true,
          )
          .trim()
          .split("\n");
        const lookup = (b: string) =>
          refs.find((s) => s.endsWith("\trefs/heads/" + b))?.split("\t")[0];
        remoteBase = lookup(argument) ?? "";
        if (
          !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(remoteBase) ||
          lookup(current.branch) !== current.head
        )
          throw Error("desk_conflict");
      }
    }

    const summary = [
      action === "pr" ? "gh" : "git",
      this.root,
      current.branch,
      current.head,
      action,
      action === "merge"
        ? current.trees.find((t) => t.branch === argument)?.head
        : undefined,
      target,
      remoteBase,
      argument,
      ...files.map((f) => `${f.path} · ${f.digest}`),
    ]
      .filter(Boolean)
      .join("\n");
    if (summary.length > 16384) throw Error("desk_limit");
    return { summary, current, target };
  }
  propose(input: Revision): DeskResult {
    const revision = structuredClone(input);
    const { summary } = this.check(revision);
    const digest = hash(JSON.stringify([randomUUID(), summary, revision]));
    const expires = Date.now() + 90000;
    this.pending = { revision, digest, summary, expires };
    return { kind: "propose", digest, summary };
  }
  confirm(digest: string): DeskResult {
    const intent = this.pending;
    this.pending = undefined;
    if (
      !this.db ||
      !intent ||
      digest !== intent.digest ||
      Date.now() > intent.expires
    )
      throw Error("desk_conflict");
    const { revision } = intent;
    const { summary, current, target } = this.check(revision);
    if (summary !== intent.summary) throw Error("desk_conflict");
    const { action, argument, paths } = revision;
    const backup =
      action === "restore"
        ? paths.map((p) => {
            const bytes = safePath(this.root, p);
            if (
              !bytes ||
              bytes.length > 256 * 1024 ||
              hash(bytes) !== current.files.find((f) => f.path === p)?.digest
            )
              throw Error("desk_protected");
            const text = new TextDecoder("utf-8", { fatal: true }).decode(
              bytes,
            );
            if (redactSensitiveText(text, 256 * 1024) !== text)
              throw Error("desk_protected");
            return { path: p, text: bytes.toString("base64") };
          })
        : undefined;
    const approved = {
      ...intent,
      executor: action === "pr" ? "gh" : "git",
      before: current.files
        .filter((f) => paths.includes(f.path))
        .map((f) => ({ path: f.path, digest: f.digest })),
      branch: current.branch,
      head: current.head,
      owner: this.root,
      approvedAt: Date.now(),
      backup,
    };
    const key = "git:" + digest;
    this.db.set("repository", key, { ...approved, state: "approved" }, 0);
    const record = this.db.get("repository", key);
    if (
      !record ||
      record.state !== "approved" ||
      record.owner !== this.root ||
      record.executor !== approved.executor ||
      record.digest !== digest ||
      record.summary !== summary ||
      JSON.stringify(record.revision) !== JSON.stringify(revision) ||
      Date.now() > intent.expires
    )
      throw Error("desk_conflict");
    const git = (args: string[]) => this.git.run(args);
    let result = "";
    try {
      switch (action) {
        case "stage":
          git(["add", "--", ...paths]);
          break;
        case "unstage":
          git([
            "restore",
            "--staged",
            "--source=" + current.head,
            "--",
            ...paths,
          ]);
          break;
        case "restore":
          git([
            "restore",
            "--worktree",
            "--source=" + current.head,
            "--",
            ...paths,
          ]);
          break;
        case "commit":
          git(["commit", "--only", "-m", argument, "--", ...paths]);
          result = git(["rev-parse", "HEAD"]).trim();
          break;
        case "push":
          this.git.run(
            ["push", "origin", current.head + ":refs/heads/" + current.branch],
            "git",
            true,
          );
          result = current.head;
          break;
        case "pr": {
          result = this.git
            .run(
              [
                "pr",
                "create",
                "--repo",
                target
                  .replace(/^git@([^:]+):/, "https://$1/")
                  .replace(/\.git$/, ""),
                "--head",
                current.branch,
                "--base",
                argument,
                "--fill",
              ],
              "gh",
              true,
            )
            .trim();
          const expected =
            target
              .replace(/^git@([^:]+):/, "https://$1/")
              .replace(/\.git$/, "") + "/pull/";
          if (
            !result.startsWith(expected) ||
            !/^\d+$/.test(result.slice(expected.length))
          )
            throw Error("desk_unknown");
          break;
        }
        case "merge":
          git([
            "merge",
            "--ff-only",
            current.trees.find((t) => t.branch === argument)!.head,
          ]);
          break;
        case "worktree":
          git(["worktree", "add", "-b", argument, target, current.head]);
          result = target;
          break;
      }
      const after = this.review();
      if (action === "merge") result = after.head;
      this.db.set(
        "repository",
        key,
        { ...approved, state: "completed", after: after.version, result },
        1,
      );
      return { kind: "confirm", result };
    } catch {
      this.db.set("repository", key, { ...approved, state: "unknown" }, 1);
      throw Error("desk_unknown");
    }
  }
}
