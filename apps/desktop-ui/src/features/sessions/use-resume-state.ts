import {
  createContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { ReadingPoint, ReadingState, DeskRequest } from "@corax/protocol";
import type { CoraxRunnerClient } from "../../runner/client.js";
import type { SessionRow } from "../../app/session-labels.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { sameProject } from "../../runner/workspace.js";

export type Reading = {
  initial: ReadingState;
  through: number;
  save: (point: ReadingPoint | null, seen: number) => void;
};
export const ReadingContext = createContext<Reading | undefined>(undefined);

type Bind = { group: string; thread: string; workspace: string };
type Patch = { hasDraft?: boolean; seen?: number };
// One writer per active binding. A final clear must follow any save already on the wire.
export class ResumeWriter {
  private revision = 0;
  private readonly key: string;
  private clear?: { revision?: number };
  private queued?: string;
  private last?: string;
  private loading = true;
  private sending = false;
  private timer?: ReturnType<typeof setTimeout>;
  private connected: () => boolean;
  constructor(
    private client: CoraxRunnerClient,
    private bind: Bind,
    private patch: (p: Patch) => void,
    private warning: (flag: boolean) => void,
    private clears = new Map<string, { revision?: number }>(),
  ) {
    this.connected = client.connectionGuard();
    this.key = JSON.stringify([bind.workspace, bind.group, bind.thread]);
  }
  private async request(request: DeskRequest) {
    const { group, thread, workspace } = this.bind;
    if (!this.connected() || this.client.workspace !== workspace)
      throw Error("desk_scope");
    const result = await this.client.command({ type: "desk.action", request });
    const r = result.desk;
    if (
      !this.connected() ||
      this.client.workspace !== workspace ||
      !result.ok ||
      !r ||
      !("group" in r) ||
      r.group !== group ||
      r.thread !== thread ||
      r.kind !== request.kind
    )
      throw Error("desk_scope");
    return r;
  }
  async load() {
    const { group, thread } = this.bind;
    const r = await this.request({ kind: "resumeState", group, thread });
    if (r.kind !== "resumeState") throw Error("desk_scope");
    this.revision = r.revision;
    this.last = r.text;
    this.patch({ hasDraft: !!r.text, seen: r.state.seen });
    this.loading = false;
    const clear = this.clears.get(this.key);
    if (clear && this.queued === undefined) {
      if (r.text && clear !== this.clear && clear.revision !== r.revision) {
        this.warning(true);
        this.clears.delete(this.key);
        return r;
      }
      this.clear = clear;
      this.queued = "";
    }
    if (this.queued !== undefined) void this.flush();
    return clear ? { ...r, text: "" } : r;
  }
  change(text: string) {
    clearTimeout(this.timer);
    if (!text) {
      this.clear = { revision: this.loading ? undefined : this.revision };
      this.clears.set(this.key, this.clear);
    } else {
      this.clear = undefined;
      this.clears.delete(this.key);
    }
    this.queued = text;
    if (!text) void this.flush();
    else this.timer = setTimeout(() => void this.flush(), 240);
  }
  async flush() {
    clearTimeout(this.timer);
    if (this.loading || this.sending || this.queued === undefined) return;
    const value = this.queued;
    this.queued = undefined;
    const clear = this.clear;
    const confirmed = () => {
      if (clear && clear === this.clears.get(this.key))
        this.clears.delete(this.key);
    };
    if (value === this.last) {
      confirmed();
      this.warning(false);
      return;
    }
    const { group, thread } = this.bind;
    const text = value.length <= 65536 && !value.includes("\0") ? value : "";
    if (clear) clear.revision = this.revision;
    this.sending = true;
    try {
      const r = await this.request({
        kind: "draft",
        group,
        thread,
        revision: this.revision,
        text,
      });
      if (r.kind !== "draft" || r.revision !== this.revision + 1)
        throw Error("desk_conflict");
      this.revision = r.revision;
      this.last = r.stored ? text : "";
      confirmed();
      this.patch({ hasDraft: !!this.last });
      this.warning(this.last !== value);
    } catch {
      this.warning(true);
    } finally {
      this.sending = false;
      if (this.queued !== undefined) void this.flush();
    }
  }
  async reading(point: ReadingPoint | null, seen: number) {
    const { group, thread } = this.bind;
    try {
      const r = await this.request({
        kind: "reading",
        group,
        thread,
        state: { point, seen },
      });
      if (r.kind === "reading" && r.seen >= seen) this.patch({ seen: r.seen });
    } catch {
      this.warning(true);
    }
  }
}

export function useResumeState(
  client: CoraxRunnerClient,
  workspace: string | undefined,
  c: ConversationUiState,
  enabled: boolean,
  draft: string,
  setDraft: Dispatch<SetStateAction<string>>,
  update: Dispatch<SetStateAction<SessionRow[]>>,
) {
  const { sessionId: group, threadId: thread } = c;
  const binding = useMemo(
    () =>
      enabled && workspace && group && thread
        ? { workspace, group, thread }
        : undefined,
    [workspace, group, thread, enabled],
  );
  const clears = useRef(new Map<string, { revision?: number }>());
  const active = useRef<{
    writer: ResumeWriter;
    value: string;
    edited: boolean;
  }>(undefined);
  const [restore, setRestore] = useState<{
    binding: Bind;
    initial: ReadingState;
    save: Reading["save"];
  }>();
  const [failed, warn] = useState(false);
  useLayoutEffect(() => {
    warn(false);
    if (!binding) return;
    let live = true;
    const writer = new ResumeWriter(
      client,
      binding,
      ({ hasDraft, seen }) => {
        update((prev) => {
          const row = prev.find(
            (s) =>
              s.id === binding.group &&
              s.threadId === binding.thread &&
              sameProject(s.workspace, binding.workspace),
          );
          if (!row) return prev;
          const unreadSeq =
            seen !== undefined && (row.unreadSeq ?? 0) <= seen
              ? undefined
              : row.unreadSeq;
          if (
            row.unreadSeq === unreadSeq &&
            (hasDraft === undefined || hasDraft === row.hasDraft)
          )
            return prev;
          return prev.map((s) =>
            s === row
              ? { ...s, unreadSeq, hasDraft: hasDraft ?? s.hasDraft }
              : s,
          );
        });
      },
      (flag) => {
        if (live) warn(flag);
      },
      clears.current,
    );
    const item = { writer, value: draft, edited: false };
    active.current = item;
    void writer
      .load()
      .then((r) => {
        if (!live) return;
        if (!item.edited && !item.value && r.text) {
          item.value = r.text;
          setDraft((old) => old || r.text);
        } else if (!item.edited && item.value !== r.text)
          writer.change(item.value);
        setRestore({
          binding,
          initial: r.state,
          save: (point, seen) => {
            if (live)
              setRestore((old) =>
                old?.binding === binding
                  ? {
                      ...old,
                      initial: {
                        point,
                        seen: Math.max(seen, old.initial.seen),
                      },
                    }
                  : old,
              );
            void writer.reading(point, seen);
          },
        });
      })
      .catch(() => {
        if (live) warn(true);
      });
    const flush = () => void writer.flush();
    window.addEventListener("pagehide", flush);
    return () => {
      live = false;
      active.current = undefined;
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [binding, client, setDraft, update]);
  useLayoutEffect(() => {
    const item = active.current;
    if (item && item.value !== draft) {
      item.value = draft;
      item.edited = true;
      item.writer.change(draft);
    }
  }, [draft]);
  const reading =
    restore && restore.binding === binding
      ? {
          initial: restore.initial,
          save: restore.save,
          through: c.lastSequence,
        }
      : undefined;
  return { reading, failed: !!binding && failed };
}
