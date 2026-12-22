import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isGitBranch } from "@corax/protocol";

function within(root: string, path: string): boolean {
  const part = relative(root, path);
  return part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part);
}

async function readLine(
  root: string,
  path: string,
): Promise<string | undefined> {
  const limit = 4096;
  if (!within(root, path) || (await realpath(path)) !== path) return;
  const before = await lstat(path);
  if (!before.isFile() || before.size > limit || before.nlink !== 1) return;
  const handle = await open(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      before.ino !== stat.ino ||
      before.dev !== stat.dev ||
      stat.size > limit ||
      (await realpath(path)) !== path
    )
      return;
    const buffer = Buffer.alloc(limit + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== stat.size) return;
    const line = buffer.toString("utf8", 0, bytesRead).replace(/\r?\n$/, "");
    if (!/[\p{Cc}\uFFFD]/u.test(line)) return line;
  } finally {
    await handle.close();
  }
}

export async function readGitBranch(
  workspace: string,
): Promise<string | undefined> {
  try {
    const root = await realpath(workspace);
    let directory = join(root, ".git");
    const git = await lstat(directory);
    if (git.isFile()) {
      const pointer = await readLine(root, directory);
      if (!pointer?.startsWith("gitdir: ")) return;
      const target = pointer.slice(8);
      if (!target) return;
      directory = resolve(root, target);
    } else if (!git.isDirectory()) return;
    if (!within(root, directory) || (await realpath(directory)) !== directory)
      return;
    const head = await readLine(root, join(directory, "HEAD"));
    const prefix = "ref: refs/heads/";
    const branch = head?.startsWith(prefix)
      ? head.slice(prefix.length)
      : undefined;
    return isGitBranch(branch) ? branch : undefined;
  } catch {
    return undefined;
  }
}
