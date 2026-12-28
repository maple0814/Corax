import {
  digestText,
  isActivityItem,
  isImplementation,
  isRunFact,
  nativeKey,
  type DiagramSnapshot,
  isWorkflowGraph,
  type DiagramCommand,
  type Implementation,
} from "@corax/protocol";
import { NativeTestEvidence } from "./native-test-evidence.js";
import type { Basis } from "../orchestration/implementation.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { checksum } from "../workspace/approved-files.js";

export function fingerprint({
  basis,
  files,
  gaps,
  actions,
  status,
  source,
  tests,
}: Implementation) {
  return checksum(
    JSON.stringify([basis, files, gaps, actions, status, source, tests]),
  );
}
export function evidence(
  store: PersistenceStore,
  sessionId: string,
  threadId: string,
  command: Exclude<DiagramCommand, { type: "workflow.inspect" }>,
) {
  let cursor = 0,
    prior: Implementation | undefined,
    previous: Implementation | undefined,
    last: Implementation | undefined,
    basis: Basis | undefined;
  const snapshots = new Map<string, DiagramSnapshot>();
  const selected =
    command.type === "diagram.generate" && command.nativeRange
      ? { basis: command.basis, ...command.nativeRange }
      : undefined;
  let selectedStart = false,
    selectedEnd = false,
    conflict = false;
  const roots = new Map<string, string | undefined>();
  const remember = (key: string, digest?: string) => {
    // A duplicate start makes the reference ambiguous even if both roots agree.
    roots.set(key, roots.has(key) ? undefined : digest);
  };
  let turn: string | undefined,
    tests = new NativeTestEvidence(),
    files = new Map<string, number>(),
    incomplete = false;
  for (let page = 0; page < 128; page++) {
    const data = store.listEvents(sessionId, cursor);
    for (const e of data.events) {
      if (
        e.sessionId !== sessionId ||
        e.threadId !== threadId ||
        e.seq <= cursor
      )
        throw new Error("invalid_scope");
      cursor = e.seq;
      // The desktop pins both ends of one recorded main turn. Do not let a
      // same-numbered workflow, a repeated start or a late end replace it.
      if (selected) {
        if (e.type === "workflow.graph" && e.payload.runId === selected.basis)
          conflict = true;
        if (e.turnId === selected.basis) {
          if (e.type === "turn.started") {
            conflict ||=
              selectedStart ||
              e.seq !== selected.start ||
              e.itemId !== undefined ||
              e.payload.status !== "running" ||
              e.payload.source !== "native" ||
              !nativeKey(e.payload.nativeThread) ||
              e.payload.nativeMode === "compact";
            selectedStart = true;
          }
          if (
            e.type === "turn.completed" ||
            e.type === "turn.failed" ||
            e.type === "turn.interrupted"
          ) {
            conflict ||=
              selectedEnd ||
              !selectedStart ||
              turn !== selected.basis ||
              e.seq !== selected.end ||
              e.itemId !== undefined ||
              e.payload.nativeMode === "compact";
            selectedEnd = true;
          }
        }
      }
      // Compaction maintains the thread, it is not a new implementation task.
      if (e.payload.nativeMode === "compact" && e.type.startsWith("turn."))
        continue;
      if (e.type === "turn.started" && e.turnId) {
        const digest = e.payload.workspaceDigest;
        remember(`native:${e.turnId}`, digestText(digest) ? digest : undefined);
      }
      if (
        e.type === "run.fact" &&
        isRunFact(e.payload) &&
        e.payload.state === "started"
      ) {
        const { runId, identity, index } = e.payload;
        remember(
          `workflow:${runId}`,
          index === 1 && identity ? checksum(identity) : undefined,
        );
      }
      if (command.type === "diagram.diff" && e.type === "diagram.created") {
        if (!isImplementation(e.payload) || e.payload.sessionId !== sessionId)
          throw new Error("invalid_scope");
        if (e.payload.id === command.previous) {
          if (previous || prior) throw new Error("duplicate_report");
          previous = e.payload;
        }
        if (e.payload.id === command.id && last !== previous)
          previous = undefined;
        last = e.payload;
      }
      if (
        e.type === "diagram.created" &&
        isImplementation(e.payload) &&
        e.payload.sessionId === sessionId
      ) {
        if (command.type === "diagram.generate") {
          // The latest view follows explicit reverts. Fixed terminal reports
          // remain idempotent even when other snapshots have intervened.
          if (command.basis === "latest") snapshots.clear();
          const { id, basis: recorded, createdAt } = e.payload;
          snapshots.set(fingerprint(e.payload), {
            id,
            basis: recorded,
            createdAt,
          });
        } else if (e.payload.id === command.id) {
          if (prior) throw new Error("duplicate_report");
          prior = e.payload;
        }
      }
      if (command.type !== "diagram.generate") continue;
      const matches = (id: string) =>
        command.basis === "latest" || command.basis === id;
      // A request for the latest task must never silently select its predecessor
      // while waiting for a start receipt, terminal event or a verified graph.
      if (
        e.type === "turn.starting" ||
        e.type === "turn.started" ||
        (e.type === "run.fact" &&
          isRunFact(e.payload) &&
          e.payload.state === "started") ||
        e.type === "workflow.unavailable"
      ) {
        if (command.basis === "latest") basis = undefined;
        turn = undefined;
      }
      if (
        e.type === "workflow.graph" &&
        isWorkflowGraph(e.payload) &&
        matches(e.payload.runId)
      )
        basis = {
          id: e.payload.runId,
          status: e.payload.status,
          graph: e.payload,
          files: new Map(),
        };
      if (e.type === "turn.started") {
        turn = e.turnId;
        tests = new NativeTestEvidence();
        files = new Map();
        incomplete = false;
      }
      // Recovery commits only session.status. Attribute it solely to the
      // still-open, confirmed turn in this session and thread, even across pages.
      if (e.type === "session.status" && e.payload.status === "interrupted") {
        if (
          turn &&
          matches(turn) &&
          !e.turnId &&
          !e.itemId &&
          e.payload.reason === "runner_restart"
        ) {
          basis = {
            id: turn,
            status: "interrupted",
            files,
            tests: tests.receipts,
            incomplete: true,
          };
        }
        turn = undefined;
        continue;
      }
      if (!turn || turn !== e.turnId) continue;
      if (e.type === "activity.updated" && isActivityItem(e.payload)) {
        const item = e.payload;
        if (item.kind === "diagnostic" && item.code === "activity_limit")
          incomplete = true;
        if (item.kind === "command") tests.observe(e.itemId, e.seq, item);
        if (item.kind === "file" && item.status === "completed") {
          incomplete ||= item.truncated;
          for (const change of item.changes) {
            if (change.path && files.size < 4096) files.set(change.path, e.seq);
            else incomplete = true;
          }
        }
      }
      if (
        e.type === "turn.completed" ||
        e.type === "turn.failed" ||
        e.type === "turn.interrupted"
      ) {
        if (matches(turn))
          basis = {
            id: turn,
            status:
              e.type === "turn.completed"
                ? "completed"
                : e.type === "turn.failed"
                  ? "failed"
                  : "interrupted",
            files,
            tests: tests.receipts,
            incomplete:
              incomplete ||
              tests.incomplete ||
              (e.type === "turn.failed" &&
                e.payload.code === "codex_process_exited"),
          };
        turn = undefined;
      }
    }
    if (!data.hasMore) {
      const key = prior
        ? `${prior.source}:${prior.basis}`
        : basis
          ? `${basis.graph ? "workflow" : "native"}:${basis.id}`
          : undefined;
      return {
        prior,
        previous,
        previousRoot: previous
          ? roots.get(`${previous.source}:${previous.basis}`)
          : undefined,
        basis:
          selected &&
          (conflict ||
            !selectedStart ||
            !selectedEnd ||
            roots.has(`workflow:${selected.basis}`) ||
            basis?.graph)
            ? undefined
            : basis,
        snapshots,
        root: key ? roots.get(key) : undefined,
      };
    }
  }
  throw new Error("event_replay_incomplete");
}
