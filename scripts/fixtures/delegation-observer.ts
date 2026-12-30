import { nativeFailureTag } from "./native-failure.js";
import assert from "node:assert/strict";
import {
  isObservation,
  isUsage,
  nativeKey,
  record,
  type CoraxEvent,
  type RunFact,
  type Usage,
} from "@corax/protocol";
import type { CodexNotification } from "../../apps/runner/src/codex/app-server.js";

function failureCategory({ method, params }: CodexNotification) {
  if (method === "thread/tokenUsage/updated") return "usage_shape_or_owner";
  const turn = params.turn;
  if (!record(turn) || turn.status !== "failed") return "turn_shape_or_order";
  return `turn_failed:${nativeFailureTag(turn.error)}`;
}

// Independent of Runner's ownership map. Never retain the text of native items.
export function delegationObserver(retry = false) {
  const samples = new Map<string, Usage[]>();
  const completed = new Set<string>();
  const count = retry ? 4 : 3;
  let followup: string | undefined;
  let target: string | undefined;
  let interrupted = false;
  let interruptCalls = 0;
  let invalid = false;
  const key = (thread: string, turn: string) => JSON.stringify([thread, turn]);
  const textOnly = (item: unknown) =>
    record(item) &&
    ["userMessage", "agentMessage", "reasoning", "plan"].includes(
      String(item.type),
    );

  function receive({ method, params }: CodexNotification) {
    const { threadId, turn, turnId, tokenUsage } = params;
    if (method === "thread/tokenUsage/updated") {
      if (
        !nativeKey(threadId) ||
        !nativeKey(turnId) ||
        !record(tokenUsage) ||
        !record(tokenUsage.last) ||
        !record(tokenUsage.total)
      )
        return false;
      const id = key(threadId, turnId);
      const list = samples.get(id);
      const usage = {
        input: tokenUsage.last.inputTokens,
        total: tokenUsage.total.totalTokens,
        window: tokenUsage.modelContextWindow ?? null,
      };
      if (!list || completed.has(id) || !isUsage(usage) || list.length >= 256)
        return false;
      if (usage.total > (list.at(-1)?.total ?? -1)) list.push(usage);
      return true;
    }
    if (method !== "turn/started" && method !== "turn/completed") return true;
    if (
      !nativeKey(threadId) ||
      !record(turn) ||
      !nativeKey(turn.id) ||
      (turn.items !== undefined &&
        (!Array.isArray(turn.items) || !turn.items.every(textOnly)))
    )
      return false;
    const id = key(threadId, turn.id);
    if (method === "turn/started") {
      if (
        samples.has(id) ||
        (samples.size >= count &&
          (samples.size !== count || threadId !== followup)) ||
        (samples.size === 3 && !interrupted)
      )
        return false;
      samples.set(id, []);
    } else {
      if (!samples.has(id) || completed.has(id)) return false;
      if (target === id) {
        if (turn.status !== "interrupted" || interruptCalls !== 1) return false;
        interrupted = true;
      } else if (turn.status !== "completed") return false;
      completed.add(id);
    }
    return true;
  }
  return {
    allowFollowup(thread: string) {
      assert(!invalid && interrupted && completed.size === count && !followup);
      followup = thread;
    },
    active(f: RunFact) {
      const id = key(f.nativeThread!, f.nativeTurn!);
      return !invalid && samples.has(id) && !completed.has(id);
    },
    select(f: RunFact) {
      assert(
        retry &&
          !target &&
          f.attempt === 1 &&
          f.stepId === "s2" &&
          this.active(f),
      );
      target = key(f.nativeThread!, f.nativeTurn!);
    },
    onInterrupt(thread: string, turn: string) {
      if (!target || target !== key(thread, turn) || ++interruptCalls !== 1) {
        invalid = true;
        return false;
      }
      return true;
    },
    observe(notification: CodexNotification) {
      if (!invalid && !receive(notification)) {
        invalid = true;
        console.error("native receipt:", failureCategory(notification));
      }
      return !invalid;
    },
    verify(events: CoraxEvent[]) {
      const expected = count + Number(!!followup);
      assert(
        !invalid && samples.size === expected && completed.size === expected,
      );
      assert.equal(interrupted, retry);
      const recorded = new Map<string, Usage[]>();
      for (const event of events) {
        if (event.type !== "agent.observed") continue;
        const o = event.payload;
        assert(isObservation(o) && o.kind === "usage");
        const id = key(o.nativeThread, o.nativeTurn);
        const list = recorded.get(id) ?? [];
        // This probe independently checks the original three counters; richer
        // optional fields are verified by the live meter probe.
        const { input, total, window } = o.usage;
        if (total > (list.at(-1)?.total ?? -1))
          list.push({ input, total, window });
        else assert.deepEqual(list.at(-1), { input, total, window });
        recorded.set(id, list);
      }
      for (const [id, list] of samples) {
        if (id !== target) assert(list.length && list.at(-1)!.total > 0);
        assert.deepEqual(recorded.get(id) ?? [], list);
        recorded.delete(id);
      }
      assert.equal(recorded.size, 0);
    },
  };
}
