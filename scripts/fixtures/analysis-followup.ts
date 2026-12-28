import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  delegationIntent,
  isObservation,
  record,
  routePrompt,
  type CoraxEvent,
  type RunFact,
  type WorkflowGraph,
} from "@corax/protocol";
import type { CodexNotification } from "../../apps/runner/src/codex/app-server.js";
import {
  prefix,
  separator,
} from "../../apps/runner/src/security/history-visibility.js";
import type { Probe } from "./delegation-runner.js";

// The desktop fixture is checked under the desktop tsconfig, independently
// of Runner's Node-only build. No WebView, socket, or production registration.
const desktop = new URL(
  "../../apps/desktop-ui/test/workflow-followup-probe.ts",
  import.meta.url,
);

function checkDraft(draft: unknown, { runId, hash }: WorkflowGraph) {
  assert(typeof draft === "string");
  assert.match(runId, /^[a-f0-9-]{36}$/);
  assert.deepEqual(draft.split("\n"), [
    "Use these run records to explain what finished, what remains unconfirmed and what to do next. Analyze only. Take no actions.",
    `Run ${runId} · Revision ${hash.slice(0, 12)} · Completed #5`,
    "Steps follow the approved list. # refers to a record in this run. These records do not prove that tests passed or files are unchanged.",
    "Step 1 · Step succeeded #4",
  ]);
  // The operator edits the open-ended question, leaving all evidence intact.
  const text = [
    'Copy two fields from the line starting with "Run ": the full UUID immediately after "Run" and the #number immediately after "Completed". Return those two fields verbatim on one line separated by a single space. No labels, Markdown, tools or files.',
    ...draft.split("\n").slice(1),
  ].join("\n");
  assert.equal(routePrompt(text), "native");
  assert.equal(delegationIntent(text, { mode: "manual" }), "native");
  return text;
}

function retryQuestion(draft: unknown, graph: WorkflowGraph, facts: RunFact[]) {
  assert(typeof draft === "string" && /^[a-f0-9-]{36}$/.test(graph.runId));
  const [dispatch, bound, request, retry, next, replacement, success] = facts
    .filter((f) => f.stepId === "s2")
    .map((f) => `#${f.index}`);
  const sibling = facts.find(
    (f) => f.stepId === "s1" && f.state === "succeeded",
  );
  assert(sibling && facts.length === 12);
  assert.deepEqual(draft.split("\n"), [
    "Use these run records to explain what finished, what remains unconfirmed and what to do next. Analyze only. Take no actions.",
    `Run ${graph.runId} · Revision ${graph.hash.slice(0, 12)} · Completed #12`,
    "Steps follow the approved list. # refers to a record in this run. These records do not prove that tests passed or files are unchanged.",
    `Step 1 · Step succeeded #${sibling.index}`,
    `Step 2 · Step succeeded ${success}`,
    `  Attempt 1 · Dispatched ${dispatch} → Instance bound ${bound} → Retry requested ${request} → Retry ${retry}`,
    `  Attempt 2 · Dispatched ${next} → Instance bound ${replacement} → Step succeeded ${success}`,
  ]);
  const text = [
    "Read the records below. For Step 2, reply with only the record number for Retry requested on Attempt 1, one space, then the record number for Step succeeded on Attempt 2. Include both # signs. No tools or files.",
    ...draft.split("\n").slice(1),
  ].join("\n");
  assert.equal(routePrompt(text), "native");
  assert.equal(delegationIntent(text, { mode: "manual" }), "native");
  return { text, answer: `${request} ${success}` };
}

function nativeReceipt(thread: string, prompt: string, answer: string) {
  let valid = true;
  const fail = (reason: string) => {
    if (valid) console.error("followup receipt failed:", reason);
    valid = false;
  };
  const seen: { type: string; turn: string; id: string }[] = [];
  const observe = ({ method, params: p }: CodexNotification) => {
    if (method !== "item/started" && method !== "item/completed") return;
    const item = p.item;
    if (
      !record(item) ||
      p.threadId !== thread ||
      typeof p.turnId !== "string"
    ) {
      return fail("binding");
    }
    if (item.type === "reasoning") return;
    if (item.type === "userMessage" && method === "item/started") {
      const parts = item.content;
      if (
        !Array.isArray(parts) ||
        parts.length !== 1 ||
        !record(parts[0]) ||
        parts[0].type !== "text" ||
        parts[0].text !== prompt
      )
        return fail("input");
    } else if (item.type === "agentMessage" && method === "item/completed") {
      if (typeof item.text !== "string") return fail("answer_missing");
      const actual = item.text.trim();
      if (actual !== answer) {
        if (answer.startsWith("#")) return fail("answer");
        if (!/^[a-f0-9-]{36} #\d+$/.test(actual)) return fail("answer_format");
        return fail(
          actual.split(" ")[0] === answer.split(" ")[0]
            ? "answer_record"
            : "answer_run",
        );
      }
    } else if (item.type === "agentMessage" || item.type === "userMessage")
      return;
    else return fail("item");
    if (
      valid &&
      typeof item.id === "string" &&
      typeof item.type === "string" &&
      seen.length < 2
    )
      seen.push({ type: item.type, turn: p.turnId, id: item.id });
    else fail("order");
  };
  return {
    observe,
    valid: () => valid,
    check(turn: string) {
      assert(valid && seen.every((s) => s.turn === turn));
      assert.deepEqual(
        seen.map((s) => s.type),
        ["userMessage", "agentMessage"],
      );
      return seen[1].id;
    },
  };
}

function checkEvents(
  events: CoraxEvent[],
  binding: { threadId: string; turnId: string; model: string; itemId: string },
  reply: { messageId: string; text: string; answer: string },
) {
  const { threadId, turnId, model, itemId } = binding;
  assert(
    !events.some((e) =>
      /^(plan|approval|activity|workflow|run|diagram)\./.test(e.type),
    ),
  );
  const usage = events.filter((e) => e.type === "agent.observed");
  assert(
    usage.length > 0 &&
      usage.every(
        ({ turnId: owner, payload: sample }) =>
          owner === turnId &&
          isObservation(sample) &&
          sample.kind === "usage" &&
          !sample.origin &&
          sample.nativeThread === threadId &&
          sample.nativeTurn === turnId,
      ),
  );
  console.log("followup: main usage samples", usage.length);
  const created = events.filter((e) => e.type === "message.created");
  assert.deepEqual(
    created.map((e) => e.payload),
    [{ messageId: reply.messageId, role: "user", text: reply.text }],
  );
  const turns = events.filter((e) => e.type.startsWith("turn."));
  assert.deepEqual(
    turns.map((e) => e.type),
    ["turn.starting", "turn.started", "turn.completed"],
  );
  const start = turns[1].payload;
  assert(
    start.messageId === reply.messageId &&
      start.nativeThread === threadId &&
      start.source === "native",
  );
  assert(
    turns
      .slice(1)
      .every(
        (e) =>
          e.turnId === turnId &&
          e.payload.main === "codex" &&
          e.payload.model === model &&
          !e.payload.handoff &&
          !e.payload.nativeMode,
      ),
  );
  assert.equal(turns[2].payload.status, "completed");
  const deltas = events.filter((e) => e.type === "message.delta");
  assert(
    deltas.length &&
      deltas.every(
        (e) =>
          e.turnId === turnId &&
          e.itemId === itemId &&
          e.seq > turns[1].seq &&
          e.seq < turns[2].seq,
      ),
  );
  assert.equal(
    deltas
      .map((e) => e.payload.delta)
      .join("")
      .trim(),
    reply.answer,
  );
  return deltas.length;
}

export async function prepareFollowup(
  probe: Pick<Probe, "events" | "command" | "wait">,
  graph: WorkflowGraph,
  threadId: string,
  model: string,
  retryFacts?: RunFact[],
) {
  const { events, command, wait } = probe;
  const { inspectFollowup } = await import(desktop.href);
  const draft: unknown = inspectFollowup(events, undefined, !!retryFacts);
  const { text, answer } = retryFacts
    ? retryQuestion(draft, graph, retryFacts)
    : { text: checkDraft(draft, graph), answer: `${graph.runId} #5` };
  console.log("followup: draft checked");
  const prompt =
    prefix + JSON.stringify({ workspace: "workspace" }) + separator + text;
  const receipt = nativeReceipt(threadId, prompt, answer);
  const messageId = randomUUID();
  const reply = { messageId, text, answer };
  const first = events.length;
  return {
    prompt,
    observe: receipt.observe,
    async send(sessionId: string, failed: () => boolean) {
      const request = {
        type: "turn.send",
        sessionId,
        main: "codex",
        messageId,
        text,
      } as const;
      const { turnId } = await command(request);
      assert(turnId);
      console.log("followup: accepted");
      await wait(
        () =>
          failed() ||
          !receipt.valid() ||
          events
            .slice(first)
            .some((e) => /^turn\.(completed|failed|interrupted)$/.test(e.type)),
        90000,
      );
      assert(!failed());
      const itemId = receipt.check(turnId);
      console.log("followup: native input and reply checked");
      const segments = checkEvents(
        events.slice(first),
        { threadId, turnId, model, itemId },
        reply,
      );
      const before = events.length;
      console.log("followup: journal checked");
      assert.equal((await command(request)).turnId, turnId);
      assert.equal(events.length, before);
      assert.equal(inspectFollowup(events, reply, !!retryFacts), draft);
      console.log({ followup: "matched", segments, duplicate: "same receipt" });
      return turnId;
    },
    replay(restored: CoraxEvent[]) {
      assert(receipt.valid());
      assert.equal(inspectFollowup(restored, reply, !!retryFacts), draft);
    },
  };
}
