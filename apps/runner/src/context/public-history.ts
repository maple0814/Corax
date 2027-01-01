import {
  isImportedHistory,
  isRunFact,
  runEnded,
  type CoraxEvent,
} from "@corax/protocol";
import { internalPrompt } from "../security/history-visibility.js";
import { fitPublicHistory } from "./workflow-history.js";
import type {
  PersistenceStore,
  RecentHistory,
} from "../persistence/store-port.js";

function publicQuestion(text: string) {
  return text.trim() && !internalPrompt(text);
}

export function publicHistory(
  store: PersistenceStore,
  sessionId: string,
  threadId: string,
  mode: "reuse-native" | "transfer" | "legacy-rebuild" | "local",
) {
  return historyForHandoff(store, sessionId, threadId, mode).history;
}

export function historyForHandoff(
  store: PersistenceStore,
  sessionId: string,
  threadId: string,
  mode: "reuse-native" | "transfer" | "legacy-rebuild" | "local" | "live-local",
) {
  const reuseNative = mode === "reuse-native";
  const allowLegacy = mode === "legacy-rebuild";
  const live = mode === "live-local";
  const local = mode === "local" || live;
  const window = store.publicHistoryWindow?.(sessionId, threadId, local);
  let cursor = 0,
    throughSeq = 0,
    attemptSeq = 0,
    question = "",
    answer = "",
    turn: string | undefined,
    questionMessageId: string | undefined,
    lastConfirmedSeq = 0,
    truncated = false;
  const rounds: RecentHistory["rounds"] = [];
  let workflow: CoraxEvent | undefined;
  let terminal: CoraxEvent | undefined;
  let latestCompleted: { turnId: string; seq: number } | undefined;
  let earlierWorkflow = false;
  type NoReply = RecentHistory["rounds"][number]["noReply"];
  const append = (prompt: string, answers: string[], noReply?: NoReply) => {
    if (live) return;
    rounds.push({ question: prompt, answers, noReply });
    if (rounds.length > 8) {
      rounds.shift();
      truncated = true;
    }
  };
  const appendTurn = (status?: NoReply) => {
    // Join deltas before checking the tail: a pair may straddle two frames.
    // A capped prefix must not be filled in from a later, unrelated delta.
    const reply = answer.replace(/[\uD800-\uDBFF]$/, "");
    truncated ||= reply !== answer;
    if (!reply) append(question, [], status);
    else append(question, [status ? `[${status}]\n${reply}` : reply]);
  };
  // The message and its deduplication receipt exist before the carrier accepts
  // a turn. Wait until the next boundary so late confirmations still count.
  const finishPending = () => {
    if (!local || !question) return;
    if (!turn) {
      truncated = true;
      return;
    }
    appendTurn("unfinished response");
    throughSeq = Math.max(throughSeq, lastConfirmedSeq);
  };
  for (const event of window?.events ?? legacyEvents(store, sessionId)) {
    if (
      event.sessionId !== sessionId ||
      event.threadId !== threadId ||
      event.seq <= cursor
    )
      throw new Error("session_scope_mismatch");
    cursor = event.seq;
    if (
      local &&
      event.type === "run.fact" &&
      isRunFact(event.payload) &&
      runEnded(event.payload)
    ) {
      terminal = event;
      continue;
    }
    if (
      local &&
      (event.type === "workflow.graph" || event.type === "workflow.unavailable")
    ) {
      earlierWorkflow ||= !!workflow;
      workflow = event;
      continue;
    }
    if (event.type === "history.imported" || event.type === "history.forked") {
      if (!isImportedHistory(event.payload))
        throw new Error("event_replay_incomplete");
      throughSeq = event.seq;
      // Codex already owns these turns. Never echo its history back to it.
      if (reuseNative || live) continue;
      truncated ||= event.payload.truncated;
      let replies: string[] | undefined;
      for (const message of event.payload.messages) {
        if (message.role === "user") {
          // Older Codex histories may contain full Corax reference envelopes
          // or internal planner prompts, including private project context.
          if (!publicQuestion(message.text)) {
            replies = undefined;
            truncated = true;
            continue;
          }
          replies = [];
          append(message.text, replies);
        } else if (replies) replies.push(message.text);
        else truncated = true;
      }
      continue;
    }
    if (event.type === "message.created") {
      finishPending();
      // A rejected or unfinished send retires the previous handoff even
      // though it must never advance the public history cursor.
      latestCompleted = undefined;
      attemptSeq = event.seq;
      const text = event.payload.text;
      question =
        event.payload.role === "user" &&
        typeof text === "string" &&
        publicQuestion(text)
          ? text
          : "";
      questionMessageId =
        event.payload.role === "user" &&
        typeof event.payload.messageId === "string"
          ? event.payload.messageId
          : undefined;
      if (!question) truncated = true;
      answer = "";
      turn = undefined;
    }
    if (
      event.payload.nativeMode === "compact" &&
      event.type.startsWith("turn.")
    ) {
      question = answer = "";
      questionMessageId = undefined;
      turn = undefined;
      continue;
    }
    if (event.type === "turn.started") {
      if (
        local &&
        questionMessageId &&
        event.payload.messageId !== undefined &&
        event.payload.messageId !== questionMessageId
      )
        throw new Error("event_replay_incomplete");
      turn = event.turnId;
      lastConfirmedSeq = event.seq;
      if (live && event.payload.source === "native") {
        // A body turn consumed the previous receipts; compaction did not.
        workflow = terminal = undefined;
        earlierWorkflow = false;
      }
    }
    if (
      event.type === "message.delta" &&
      event.payload.publicProgress !== true &&
      !live &&
      turn &&
      turn === event.turnId &&
      typeof event.payload.delta === "string"
    ) {
      lastConfirmedSeq = event.seq;
      answer += event.payload.delta;
      if (answer.length > 8192) {
        truncated = true;
        answer = answer.slice(0, 8192);
      }
    }
    if (event.type === "turn.failed" || event.type === "turn.interrupted") {
      if (local && question && turn && event.turnId === turn) {
        // The outcome is part of the public record. An incomplete response
        // may still fit in full; only omitted content counts as truncation.
        appendTurn(event.type);
        throughSeq = event.seq;
      } else truncated = true;
      question = answer = "";
      turn = undefined;
      questionMessageId = undefined;
      continue;
    }
    if (
      event.type !== "turn.completed" ||
      turn !== event.turnId ||
      (!turn && !allowLegacy)
    )
      continue;
    if (turn) latestCompleted = { turnId: turn, seq: event.seq };
    throughSeq = event.seq;
    if (reuseNative && (event.payload.main ?? "codex") === "codex") {
      rounds.length = 0;
      truncated = false;
    } else if (question) {
      appendTurn();
    }
    turn = undefined;
    question = answer = "";
    questionMessageId = undefined;
  }
  finishPending();
  // A live carrier already owns the chat. Only omitted new receipts count
  // towards truncation, not earlier chat, rejected attempts or partial replies.
  throughSeq = live
    ? (workflow?.seq ?? 0)
    : Math.max(throughSeq, workflow?.seq ?? 0);
  truncated = earlierWorkflow || (!live && (truncated || !!window?.truncated));
  return {
    deliveredTurn:
      latestCompleted?.seq === throughSeq &&
      (!terminal || terminal.seq < throughSeq)
        ? latestCompleted.turnId
        : undefined,
    history: {
      ...fitPublicHistory(
        { rounds, throughSeq, truncated },
        store,
        workflow,
        terminal,
      ),
      throughSeq,
    },
    attemptSeq,
  };
}

// Compatibility stores retain their existing replay contract. SQLite uses the
// bounded public window so old tool activity cannot exhaust a replay scan.
function* legacyEvents(store: PersistenceStore, sessionId: string) {
  let cursor = 0;
  for (let page = 0; ; page++) {
    if (page >= 128) throw new Error("event_replay_incomplete");
    const data = store.listEvents(sessionId, cursor);
    if (!data.events.length && data.hasMore)
      throw new Error("event_replay_incomplete");
    for (const event of data.events) {
      yield event;
      cursor = event.seq;
    }
    if (!data.hasMore) return;
  }
}
