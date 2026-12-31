import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, join } from "node:path";
import { contextSources } from "@corax/protocol";
import type { PersistenceStore } from "../persistence/store-port.js";
import {
  assembleContext,
  type AssembledContext,
  type ContextInput,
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
  session: {
    id: string;
    threadId: string;
    workspace: string;
    nativeId?: string;
    persistent?: boolean;
    rebuildSummary?: { summary: string; throughSeq: number };
    localContext?: { summary: string; throughSeq: number; truncated: boolean };
  },
  request: string,
  store?: PersistenceStore,
  readMemory?: () => ContextInput["memory"],
  skill?: SourceText,
  planning = false,
  materials?: SourceText,
  unassociated = false,
): Promise<AssembledContext> {
  const root = await realpath(session.workspace);
  const absent = { text: "", state: "missing" } as const;
  const [agents, standards] = unassociated
    ? [absent, absent]
    : await Promise.all([
        readRule(root, "agents"),
        readRule(root, "standards"),
      ]);
  // A live native thread retains its own turns even if it cannot survive a restart.
  const history =
    session.localContext ??
    (session.nativeId || session.persistent
      ? session.rebuildSummary !== undefined
        ? { ...session.rebuildSummary, truncated: true }
        : { rounds: [], throughSeq: 0, truncated: false }
      : store?.recentHistory(session.id, session.threadId));
  return assembleContext({
    planning,
    materials,
    // A confirmation, revocation or deletion can finish during rule I/O.
    memory: readMemory?.(),
    skill,
    request: { text: request },
    agents,
    standards,
    workspace: unassociated ? absent : { text: basename(root) },
    history: history ?? { text: "", state: "unavailable" },
  });
}
