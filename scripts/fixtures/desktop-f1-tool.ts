import assert from "node:assert/strict";
import { isIdentifier, record, type CoraxEvent } from "@corax/protocol";
import type {
  CodexAppServer,
  CodexNotification,
} from "../../apps/runner/src/codex/app-server.js";

export const f1ToolInstruction =
  "Run exactly one read-only shell command: sleep 2. Do not read or change files, delegate, or use any other tools. Do not narrate the command. After it exits successfully, ";
export const matchesSleep = (command: unknown) =>
  typeof command === "string" &&
  (command === "sleep 2" ||
    /^\/bin\/(?:zsh|bash|sh) -l?c 'sleep 2'$/.test(command));
// A stored preview cannot establish the executable identity. The independent
// native observer checks the original command before this redaction is allowed.
const matchesPreview = (command: unknown) =>
  typeof command === "string" &&
  (command === "sleep 2" || /^\[PATH\] -l?c 'sleep 2'$/.test(command));
const textOnly = (item: unknown) =>
  record(item) &&
  ["userMessage", "agentMessage", "reasoning", "plan"].includes(
    String(item.type),
  );
// Codex may include a completed context-compaction marker in the terminal
// turn summary. It has no tool side effect and is safe to accept only with a
// valid item identity; every other non-text item remains rejected below.
const terminalMetadata = (item: unknown) =>
  record(item) && item.type === "contextCompaction" && isIdentifier(item.id);

export type F1ToolFailure =
  | "invalid_turn_started"
  | "invalid_turn_completed"
  | "invalid_turn_items"
  | "invalid_command_event";

export function observeF1Tool(
  codex: CodexAppServer,
  isEnabled: boolean,
  report: (stage: "start" | "complete") => void,
) {
  let hasFailed = false,
    terminal = false,
    failureCode: F1ToolFailure | undefined;
  let thread: string | undefined,
    turn: string | undefined,
    item: string | undefined;
  const statuses: string[] = [];
  let turnItems:
    | Array<{
        type: string | null;
        status: string | null;
        hasId: boolean;
        isCommandExecution: boolean;
        matchesExpectedCommand: boolean;
        exitCode: number | null;
      }>
    | undefined;
  const reject = (code: F1ToolFailure) => {
    hasFailed = true;
    failureCode ??= code;
  };
  function matches(raw: unknown) {
    return (
      isEnabled &&
      record(raw) &&
      raw.type === "commandExecution" &&
      raw.id === item &&
      matchesSleep(raw.command)
    );
  }
  function notification({ method, params: p }: CodexNotification) {
    if (method === "turn/started" && isEnabled) {
      if (
        thread ||
        !record(p.turn) ||
        !isIdentifier(p.turn.id) ||
        !isIdentifier(p.threadId)
      )
        reject("invalid_turn_started");
      else {
        thread = p.threadId;
        turn = p.turn.id;
      }
      return;
    }
    if (method === "turn/completed" && isEnabled) {
      if (
        terminal ||
        statuses.length !== 2 ||
        p.threadId !== thread ||
        !record(p.turn) ||
        p.turn.id !== turn ||
        p.turn.status !== "completed"
      )
        reject("invalid_turn_completed");
      if (record(p.turn) && p.turn.items !== undefined) {
        const items = p.turn.items;
        turnItems = Array.isArray(items)
          ? items.map((raw) => ({
              type:
                record(raw) && typeof raw.type === "string" ? raw.type : null,
              status:
                record(raw) && typeof raw.status === "string"
                  ? raw.status
                  : null,
              hasId: record(raw) && isIdentifier(raw.id),
              isCommandExecution:
                record(raw) && raw.type === "commandExecution",
              matchesExpectedCommand:
                record(raw) && raw.type === "commandExecution"
                  ? matchesSleep(raw.command)
                  : false,
              exitCode:
                record(raw) && typeof raw.exitCode === "number"
                  ? raw.exitCode
                  : null,
            }))
          : undefined;
        if (!Array.isArray(items)) reject("invalid_turn_items");
        else {
          const commandItems = items.filter(
            (i) => record(i) && i.type === "commandExecution",
          );
          const unsupported = items.filter(
            (i) =>
              !textOnly(i) &&
              !terminalMetadata(i) &&
              !(record(i) && i.type === "commandExecution"),
          );
          const terminalCommandsValid =
            commandItems.length === 0
              ? true
              : commandItems.length === 1 &&
                commandItems.every(
                  (i) =>
                    matches(i) &&
                    record(i) &&
                    i.status === "completed" &&
                    i.exitCode === 0,
                );
          if (!items.length || unsupported.length || !terminalCommandsValid)
            reject("invalid_turn_items");
        }
      }
      terminal = true;
      return;
    }
    if (method !== "item/started" && method !== "item/completed") return;
    if (textOnly(p.item)) return;
    const raw = p.item;
    const isStart = method === "item/started";
    if (
      !isEnabled ||
      hasFailed ||
      terminal ||
      p.threadId !== thread ||
      p.turnId !== turn ||
      !record(raw) ||
      raw.type !== "commandExecution" ||
      !matchesSleep(raw.command) ||
      !isIdentifier(raw.id) ||
      (p.itemId !== undefined && p.itemId !== raw.id) ||
      (isStart
        ? item || raw.status !== "inProgress"
        : raw.id !== item ||
          statuses.length !== 1 ||
          raw.status !== "completed" ||
          raw.exitCode !== 0)
    ) {
      reject("invalid_command_event");
      return;
    }
    if (isStart) item = raw.id;
    statuses.push(isStart ? "running" : "completed");
    report(isStart ? "start" : "complete");
  }
  codex.on("notification", notification);
  return {
    matches,
    snapshot: () => ({
      failed: hasFailed,
      failureCode: failureCode ?? null,
      terminal,
      starts: statuses.filter((status) => status === "running").length,
      completions: statuses.filter((status) => status === "completed").length,
      ...(turnItems ? { turnItems } : {}),
    }),
    verify() {
      assert(!hasFailed);
      assert.deepEqual(statuses, isEnabled ? ["running", "completed"] : []);
      assert.equal(terminal, isEnabled);
    },
    close: () => codex.off("notification", notification),
  };
}

export function f1ToolEvents(
  events: CoraxEvent[],
  turnId: string,
  carrier: string,
) {
  const tools = events.filter((e) => e.type === "activity.updated");
  assert.equal(tools.length, 2);
  const [start, end] = tools;
  assert(start.itemId && start.itemId === end.itemId);
  assert.deepEqual(
    tools.map((e) => [e.turnId, e.payload.kind, e.payload.status]),
    [
      [turnId, "command", "running"],
      [turnId, "command", "completed"],
    ],
  );
  assert(
    tools.every(
      (e) => matchesPreview(e.payload.command) && !e.payload.truncated,
    ),
  );
  assert.equal(end.payload.exitCode, 0);
  assert(start.seq < end.seq);
  const turn = events.find(
    (e) => e.type === "turn.started" && e.turnId === turnId,
  );
  const terminal = events.find(
    (e) => e.type === "turn.completed" && e.turnId === turnId,
  );
  assert(
    turn &&
      terminal &&
      turn.payload.nativeThread === carrier &&
      turn.seq < start.seq &&
      end.seq < terminal.seq,
  );
  return end;
}
