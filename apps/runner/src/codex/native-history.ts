import { internalPrompt } from "../security/history-visibility.js";
import {
  matchesSequence,
  type NativeSequence,
} from "../domain/native-sequence.js";
import { safePublicTurn } from "./public-turn.js";
import { publicDigest } from "./public-receipt.js";
import { isNativeModel } from "./models.js";
import {
  mainSources,
  matchesWorkspace,
  standaloneThread,
} from "./thread-scope.js";
import { createHash } from "node:crypto";
import type {
  NativePreview,
  ImportedHistory,
  WorkbenchError,
} from "@corax/protocol";
import { isRecord, type RpcResponse } from "./rpc.js";
import { redactSensitiveText } from "../security/redaction.js";

type Request = (
  method: string,
  params: Record<string, unknown>,
) => Promise<RpcResponse>;
export class NativeFailure extends Error {
  constructor(readonly code: WorkbenchError) {
    super(code);
  }
}
export type NativePort = Pick<NativeHistory, "list" | "read" | "resume">;
type ImportAnchor = { head: string; digest: string };
export const isNativeId = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(v);
function checkScope(
  thread: unknown,
  workspace: string,
  expected?: string,
): asserts thread is Record<string, unknown> & { id: string } {
  if (
    !isRecord(thread) ||
    !isNativeId(thread.id) ||
    (expected !== undefined && thread.id !== expected) ||
    thread.ephemeral !== false ||
    !standaloneThread(thread) ||
    !matchesWorkspace(thread.cwd, workspace)
  )
    throw new NativeFailure("session_scope_mismatch");
}
function discovery(cwd: string) {
  return {
    cwd,
    archived: false,
    sourceKinds: mainSources,
    currentAccountOnly: true,
  };
}
function previewOf(
  row: Record<string, unknown> & { id: string },
): NativePreview | undefined {
  if (
    !Number.isSafeInteger(row.updatedAt) ||
    Number(row.updatedAt) < 0 ||
    Number(row.updatedAt) > 8640000000000
  )
    return;
  const title =
    typeof row.name === "string"
      ? row.name
      : typeof row.preview === "string"
        ? row.preview
        : "";
  return {
    nativeId: row.id,
    title: internalPrompt(title)
      ? ""
      : redactSensitiveText(title, 150).slice(0, 160),
    updatedAt: Number(row.updatedAt),
  };
}
export function verifyPreview(
  current: NativePreview | undefined,
  selected: NativePreview,
) {
  if (
    !current ||
    current.nativeId !== selected.nativeId ||
    current.updatedAt !== selected.updatedAt ||
    current.title !== selected.title
  )
    throw new NativeFailure("native_diverged");
}
function checkIdle(thread: Record<string, unknown>) {
  if (!isRecord(thread.status)) throw new NativeFailure("native_unknown");
  if (thread.status.type === "active") throw new NativeFailure("native_busy");
  if (thread.status.type !== "idle" && thread.status.type !== "notLoaded")
    throw new NativeFailure("native_unknown");
}
// A project listing is paged, not a snapshot. A contradictory row makes
// its ID ineligible for this scan, even if another matching row follows.
function collectPreview(
  row: unknown,
  workspace: string,
  found: Map<string, NativePreview>,
  conflicts: Set<string>,
) {
  if (!isRecord(row) || !isNativeId(row.id) || conflicts.has(row.id)) return;
  const id = row.id;
  try {
    checkScope(row, workspace);
    checkIdle(row);
    const preview = previewOf(row);
    if (!preview) throw new NativeFailure("native_unknown");
    const previous = found.get(id);
    if (previous) verifyPreview(preview, previous);
    else found.set(id, preview);
  } catch (error) {
    if (!(error instanceof NativeFailure)) throw error;
    found.delete(id);
    conflicts.add(id);
  }
}
function readTurns(thread: Record<string, unknown>): Record<string, unknown>[] {
  checkIdle(thread);
  if (!Array.isArray(thread.turns)) throw new NativeFailure("native_unknown");
  const turns: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const turn of thread.turns as unknown[]) {
    if (!isRecord(turn) || !isNativeId(turn.id) || seen.has(turn.id))
      throw new NativeFailure("native_unknown");
    if (turn.status === "inProgress") throw new NativeFailure("native_busy");
    if (!["completed", "failed", "interrupted"].some((s) => s === turn.status))
      throw new NativeFailure("native_unknown");
    seen.add(turn.id);
    turns.push(turn);
  }
  return turns;
}
function visibleTurn(turn: Record<string, unknown>) {
  if (turn.status !== "completed") return { messages: [], truncated: true };
  if (!Array.isArray(turn.items)) throw new NativeFailure("native_unknown");
  const visible = safePublicTurn(turn.items);
  if (!visible) throw new NativeFailure("native_unknown");
  return visible;
}

function verifySequence(
  nativeId: string,
  turns: Record<string, unknown>[],
  through: number,
  sequence?: NativeSequence,
) {
  if (!sequence) return;
  const matched = matchesSequence(turns, through, sequence, (turn) => {
    const digest =
      Array.isArray(turn.items) &&
      publicDigest(nativeId, String(turn.id), turn.items);
    if (!digest) throw new NativeFailure("native_unknown");
    return digest;
  });
  if (!matched) throw new NativeFailure("native_diverged");
}

// Compare only the public projection. Freeze the first response before the
// second RPC, even when a transport reuses its in-memory thread object.
function prefixDigest(
  nativeId: string,
  turns: Record<string, unknown>[],
  anchor?: ImportAnchor,
  through = turns.length,
) {
  const hash = createHash("sha256").update(
    JSON.stringify(["import:v1", nativeId]),
  );
  let matched = !anchor;
  for (const [i, turn] of turns.entries()) {
    const { messages, truncated } = visibleTurn(turn);
    hash.update(JSON.stringify([turn.id, turn.status, truncated, messages]));
    if (anchor && turn.id === anchor.head) {
      if (i >= through || anchor.digest !== hash.copy().digest("hex"))
        throw new NativeFailure("native_diverged");
      matched = true;
    }
  }
  if (!matched) throw new NativeFailure("native_diverged");
  return hash.digest("hex");
}

function publicMessages(
  turns: Record<string, unknown>[],
  head: string,
): ImportedHistory {
  const messages: ImportedHistory["messages"] = [];
  let truncated = false,
    bytes = 0;
  for (const turn of turns.slice().reverse()) {
    const visible = visibleTurn(turn);
    truncated ||= visible.truncated;
    for (const { role, text } of visible.messages.reverse()) {
      bytes += Buffer.byteLength(JSON.stringify(text));
      if (bytes > 80 * 1024 || messages.length >= 128)
        return { head, messages, truncated: true };
      messages.unshift({ role, text });
    }
  }
  return { head, messages, truncated };
}

// A completed maintenance turn has no chat text. Scope this exception to
// newly imported turns: old import:v1 receipts must keep their original hash.
function compactionOnly(turn: Record<string, unknown>) {
  return (
    turn.status === "completed" &&
    Array.isArray(turn.items) &&
    turn.items.length > 0 &&
    turn.items.every(
      (item: unknown) =>
        isRecord(item) &&
        item.type === "contextCompaction" &&
        isNativeId(item.id),
    )
  );
}
export const nativePolicy = {
  approvalPolicy: "on-request",
  sandbox: "read-only",
} as const;
export function verifyPolicy(
  result: Record<string, unknown> | undefined,
  workspace: string,
) {
  if (
    !result ||
    result.cwd !== workspace ||
    result.approvalPolicy !== "on-request" ||
    !isRecord(result.sandbox) ||
    result.sandbox.type !== "readOnly"
  )
    throw new NativeFailure("capability_unavailable");
}
export class NativeHistory {
  constructor(
    private readonly workspace: string,
    private readonly request: Request,
    private readonly onResume?: (
      id: string,
      previous: readonly string[],
      model: unknown,
      effort: unknown,
      afterPlan: boolean,
    ) => void,
  ) {}
  async list(
    check?: () => void,
    boundId?: string,
  ): Promise<{ items: NativePreview[]; truncated: boolean }> {
    if (boundId !== undefined) {
      check?.();
      const row = await this.boundEntry(boundId);
      check?.();
      const preview = previewOf(row);
      if (!preview) throw new NativeFailure("native_unknown");
      return { items: [preview], truncated: false };
    }
    const cursors = new Set<string>();
    const found = new Map<string, NativePreview>();
    const conflicts = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      check?.();
      const { result } = await this.request("thread/list", {
        ...discovery(this.workspace),
        limit: 100,
        cursor,
      });
      check?.();
      if (!Array.isArray(result?.data) || result.data.length > 100)
        throw new NativeFailure("native_unknown");
      const next = result.nextCursor;
      if (
        next != null &&
        (typeof next !== "string" ||
          !next ||
          next.length > 4096 ||
          cursors.has(next))
      )
        throw new NativeFailure("native_unknown");
      for (const row of result.data as unknown[])
        collectPreview(row, this.workspace, found, conflicts);
      // A later row on this page, or a later page within the scan bound, may
      // invalidate an earlier preview. Apply the display cap only after the
      // bounded scan so a conflict cannot leave a stale item visible.
      if (next == null) {
        const items = [...found.values()];
        return { items: items.slice(0, 100), truncated: items.length > 100 };
      }
      cursors.add(next);
      cursor = next;
    }
    return { items: [...found.values()].slice(0, 100), truncated: true };
  }
  private async inspect(nativeId: string, selected?: NativePreview) {
    const { result } = await this.request("thread/read", {
      threadId: nativeId,
      includeTurns: true,
    });
    const thread = result?.thread;
    checkScope(thread, this.workspace, nativeId);
    if (selected) verifyPreview(previewOf(thread), selected);
    return readTurns(thread);
  }
  async read(
    nativeId: string,
    after?: string,
    selected?: NativePreview,
    verify?: { anchor?: ImportAnchor; sequence?: NativeSequence },
  ): Promise<ImportedHistory & { importDigest?: string }> {
    const turns = await this.inspect(nativeId, selected);
    const head = turns.at(-1)?.id;
    if (!isNativeId(head)) throw new NativeFailure("native_unknown");
    const offset = after ? turns.findIndex((turn) => turn.id === after) + 1 : 0;
    if (after && !offset) throw new NativeFailure("native_diverged");
    verifySequence(nativeId, turns, offset, verify?.sequence);
    const added = turns.slice(offset);
    const data = publicMessages(added, head);
    if (offset && added.length && added.every(compactionOnly))
      data.truncated = true;
    if (!verify) return data;
    return {
      ...data,
      importDigest: prefixDigest(nativeId, turns, verify.anchor, offset),
    };
  }
  private async boundEntry(nativeId: string) {
    // Direct ID reads bypass account discovery and may include archived rows.
    // A missing index row is not evidence that a thread was deleted.
    const { result: page } = await this.request("thread/list", {
      ...discovery(this.workspace),
      includedThreadIds: [nativeId],
      useStateDbOnly: true,
      limit: 1,
    });
    if (
      !Array.isArray(page?.data) ||
      page.data.length !== 1 ||
      page.nextCursor !== null
    )
      throw new NativeFailure("native_unknown");
    const entry: unknown = page.data[0];
    checkScope(entry, this.workspace, nativeId);
    checkIdle(entry);
    return entry;
  }
  async resume(
    nativeId: string,
    head?: string,
    afterPlan = false,
    anchor?: ImportAnchor,
    sequence?: NativeSequence,
  ) {
    await this.boundEntry(nativeId);
    const turns = await this.inspect(nativeId);
    if (turns.at(-1)?.id !== head) throw new NativeFailure("native_diverged");
    verifySequence(nativeId, turns, turns.length, sequence);
    const expected = prefixDigest(nativeId, turns, anchor);
    const { result } = await this.request("thread/resume", {
      threadId: nativeId,
      cwd: this.workspace,
      excludeTurns: false,
      ...nativePolicy,
    });
    verifyPolicy(result, this.workspace);
    const thread = result?.thread;
    checkScope(thread, this.workspace, nativeId);
    const resumed = readTurns(thread);
    if (prefixDigest(nativeId, resumed) !== expected)
      throw new NativeFailure("native_diverged");
    if (afterPlan && (!head || !isNativeModel(result?.model)))
      throw new NativeFailure("capability_unavailable");
    this.onResume?.(
      nativeId,
      resumed.map((turn) => String(turn.id)),
      result?.model,
      result?.reasoningEffort,
      afterPlan,
    );
  }
}
