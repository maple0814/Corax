import { isPlanWorktree } from "@corax/protocol";
import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { Git, hash } from "./git.js";
import { rootIdentity } from "../workspace/approved-files.js";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";

// An approved linked checkout must still be registered to the same worktree,
// directory, branch and commit when each step dispatches or publishes a file.
export function approvedTree(root: string, assets?: RunnerAssetRegistry) {
  const dot = join(root, ".git");
  const info = lstatSync(dot, { throwIfNoEntry: false });
  if (!info || info.isDirectory()) return;
  if (!info.isFile() || info.nlink !== 1 || realpathSync(dot) !== dot)
    throw Error("workspace_changed");
  const git = new Git(root, assets);
  const values = git
    .run([
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--git-common-dir",
      "--git-dir",
      "HEAD",
      "--abbrev-ref",
      "HEAD",
    ])
    .trimEnd()
    .split(/\r?\n/);
  const [path, common, work, head, branch] = values;
  if (
    values.length !== 5 ||
    realpathSync(path) !== root ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head) ||
    !branch
  )
    throw Error("workspace_changed");
  const directory = realpathSync(work);
  const repository = realpathSync(common);
  const registered = git
    .run(["worktree", "list", "--porcelain", "-z"])
    .split("\0\0")
    .some((block) => {
      const [file, revision, ref, ...flags] = block.split("\0");
      return (
        file === "worktree " + path &&
        revision === "HEAD " + head &&
        ref ===
          (branch === "HEAD" ? "detached" : "branch refs/heads/" + branch) &&
        !flags.some((flag) => flag.startsWith("prunable"))
      );
    });
  if (!registered) throw Error("workspace_changed");
  const identity = hash(
    JSON.stringify([
      repository,
      rootIdentity(repository),
      directory,
      rootIdentity(directory),
      rootIdentity(root),
    ]),
  );
  const tree = {
    version: 1,
    repository: hash(JSON.stringify([repository, rootIdentity(repository)])),
    identity,
    head,
    branch,
  };
  if (!isPlanWorktree(tree)) throw Error("workspace_changed");
  return tree;
}
