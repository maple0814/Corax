import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, join } from "node:path";
import { contextSources } from "@corax/protocol";
import type { PersistenceStore } from "../persistence/store-port.js";
import {
  assembleContext,
  type AssembledContext,
  type SourceText,
} from "./assembler.js";

async function readRule(
  root: string,
  source: "agents" | "standards",
): Promise<SourceText> {
  const path = join(root, contextSources[source].provenance);
  const unavailable = { text: "", state: "unavailable" } as const;
  const limit = 128 * 1024;
  try {
    if (
      source === "standards" &&
      !(await lstat(join(root, "docs"))).isDirectory()
    )
      return unavailable;
    const before = await lstat(path);
    if (
      !before.isFile() ||
      before.nlink !== 1 ||
      (await realpath(path)) !== path
    )
      return unavailable;
    if (before.size > limit) return { ...unavailable, truncated: true };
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
        stat.ino !== before.ino ||
        stat.dev !== before.dev ||
        stat.nlink !== 1 ||
        stat.size > limit ||
        (await realpath(path)) !== path
      )
        return unavailable;
      const buffer = Buffer.alloc(stat.size + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const text = buffer.toString("utf8", 0, bytesRead);
      if (
        bytesRead !== stat.size ||
        text.includes("\0") ||
        text.includes("\uFFFD")
      )
        return unavailable;
      return { text };
    } finally {
      await handle.close();
    }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { text: "", state: "missing" }
      : unavailable;
  }
}

export async function loadTurnContext(
  session: { id: string; threadId: string; workspace: string },
  request: string,
  store?: PersistenceStore,
  memory?: SourceText,
  skill?: SourceText,
): Promise<AssembledContext> {
  const root = await realpath(session.workspace);
  const [agents, standards] = await Promise.all([
    readRule(root, "agents"),
    readRule(root, "standards"),
  ]);
  const history = store?.recentHistory(session.id, session.threadId);
  return assembleContext({
    memory,
    skill,
    request: { text: request },
    agents,
    standards,
    workspace: { text: basename(root) },
    history: history ?? { text: "", state: "unavailable" },
  });
}
