import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  inputWindow,
  isCoraxEvent,
  isObservation,
  isRunFact,
  record,
  type CoraxEvent,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import {
  instanceTree,
  monitorRows,
  visibleWindow,
} from "../src/features/workbench/instance-tree.js";
import { workflowAttempts } from "../src/features/workbench/workflow-attempts.js";
import { inspectFollowup } from "./workflow-followup-probe.js";

// Private stdin only. Exercise the same projection used by the desktop without
// giving the UI test access to Runner, user databases or the native adapter.
let phase = "decode";
function stream(value: unknown): CoraxEvent[] {
  assert(
    Array.isArray(value) &&
      value.length &&
      value.length <= 2048 &&
      value.every(isCoraxEvent),
  );
  return value;
}

function verifyFact(
  state: ConversationUiState,
  event: CoraxEvent,
  live: boolean,
) {
  const fact = event.payload,
    rows = state.instances;
  assert(rows && isRunFact(fact) && !state.runGaps?.length);
  const count = state.facts?.some((f) => f.attempt === 2) ? 4 : 3;
  assert.equal(rows.length, count);
  const workers = rows.filter((x) => x.role === "delegated");
  assert.equal(workers.length, count - 1);
  if (fact.state === "started") {
    assert.equal(
      state.monitorNotice?.eventId,
      live ? event.eventId : undefined,
    );
    assert(
      workers.every(
        (x) =>
          x.firstSeq === event.seq &&
          x.state === "waiting" &&
          !x.thread &&
          !x.turn,
      ),
    );
    return;
  }
  if (!fact.stepId) return;
  const key = `${fact.runId}:${fact.stepId}:${fact.attempt}`;
  const item = workers.find((x) => x.key === key);
  assert(
    item &&
      item.root === key &&
      item.model === fact.model &&
      item.fact?.index === fact.index,
  );
  const trace = state.facts!.filter((f) => f.stepId === fact.stepId);
  const attempt = workflowAttempts(trace, rows, false).at(-1)!;
  if (fact.state === "dispatch") {
    if (fact.attempt === 2) assert.equal(item.firstSeq, event.seq);
    assert(
      item.state === "waiting" && !item.turn && !item.thread && !item.usage,
    );
    assert.equal(attempt.target, "unbound");
    return;
  }
  assert.deepEqual(attempt.target, { key });
  if (fact.state === "stopping" || fact.state === "retry") {
    assert.equal(item.state, fact.state);
    assert.equal(
      item.end,
      fact.state === "retry" ? event.occurredAt : undefined,
    );
    return;
  }
  if (fact.state === "bound") {
    assert(
      item.state === "running" &&
        !item.end &&
        item.turn === fact.nativeTurn &&
        item.thread === fact.nativeThread,
    );
  } else {
    assert(
      fact.state === "succeeded" &&
        item.end === event.occurredAt &&
        item.output === fact.detail,
    );
  }
}

function verifySample(
  before: ConversationUiState,
  state: ConversationUiState,
  event: CoraxEvent,
) {
  const o = event.payload;
  assert(isObservation(o) && o.kind === "usage");
  const key = o.origin
    ? `${o.origin.runId}:${o.origin.stepId}:${o.origin.attempt}`
    : `main:${event.turnId}`;
  const rows = state.instances!;
  const matches = rows.filter(
    (x) => x.thread === o.nativeThread && x.turn === o.nativeTurn,
  );
  assert.equal(matches.length, 1);
  const [item] = matches;
  assert(
    item.key === key &&
      (item.state === "running" || item.state === "stopping") &&
      !item.end &&
      item.sampled === event.occurredAt,
  );
  assert.deepEqual(item.usage, o.usage);
  assert.deepEqual(visibleWindow(item, true), inputWindow(o.usage));
  assert.equal(visibleWindow(item, false), undefined);
  assert.deepEqual(
    rows.filter((x) => x.key !== key),
    before.instances!.filter((x) => x.key !== key),
  );
}

function verifyTerminal(
  state: ConversationUiState,
  events: CoraxEvent[],
  retry: boolean,
  follow: boolean,
) {
  const rows = state.instances!,
    graph = state.workflows?.[0];
  assert(
    !state.activeRun &&
      !state.runGaps?.length &&
      graph?.status === "completed" &&
      graph.nodes.length === 2,
  );
  assert.equal(rows.length, follow ? 5 : retry ? 4 : 3);
  assert.equal(new Set(rows.map((x) => x.turn)).size, rows.length);
  assert.equal(new Set(rows.map((x) => x.thread)).size, retry ? 3 : 2);
  const main = rows.find((x) => x.role === "main");
  const planner = events.find((e) => e.type === "turn.started");
  const start = events.find((e) => e.type === "run.fact");
  assert(
    planner &&
      start &&
      main?.firstSeq === planner.seq &&
      main.turn === planner.turnId &&
      main.thread === planner.payload.nativeThread,
  );
  assert(
    rows.every(
      (x) =>
        x.end &&
        (retry && x.fact?.stepId === "s2" && x.fact.attempt === 1
          ? x.state === "retry"
          : x.state === "completed" && x.usage) &&
        x.model &&
        x.model === main.model,
    ),
  );
  const { order } = instanceTree(rows);
  assert.equal(
    monitorRows(order, undefined, true, false, false).rows.length,
    0,
  );
  for (const node of graph.nodes) {
    const trace = state.facts!.filter((x) => x.stepId === node.stepId);
    const attempts = workflowAttempts(trace, rows, true);
    const retried = retry && node.stepId === "s2";
    assert.equal(attempts.length, retried ? 2 : 1);
    if (retried) {
      const prior = attempts[0];
      const first: string = `${graph.runId}:s2:1`;
      assert(prior.status === "retry" && prior.evidence === node.retries[0]);
      assert.deepEqual(prior.target, { key: first });
      const old = monitorRows(order, first, true, false, true);
      assert(
        old.rows.length === 1 &&
          old.item?.state === "retry" &&
          old.item.key === first &&
          old.item.firstSeq === start.seq,
      );
    }
    const attempt = attempts.at(-1)!;
    assert(
      attempt.number === (retried ? 2 : 1) &&
        attempt.evidence === node.evidence &&
        attempt.status === "succeeded" &&
        typeof attempt.target === "object",
    );
    const key: string = `${graph.runId}:${node.stepId}:${attempt.number}`;
    assert.equal(attempt.target.key, key);
    const { item, rows: visible } = monitorRows(order, key, true, false, true);
    assert(
      item &&
        visible.length === 1 &&
        visible[0] === item &&
        (retried ? item.firstSeq! > start.seq : item.firstSeq === start.seq),
    );
    assert.equal(item.thread === main.thread, node.stepId === "s1");
    assert.equal(item.output, node.stepId === "s1" ? "ALPHA" : "BETA");
    assert.deepEqual(item.inputs, []);
  }
}

function project(
  binding: { sessionId: string; threadId: string },
  events: CoraxEvent[],
  live: boolean,
  retry: boolean,
  follow: boolean,
) {
  let state: ConversationUiState = {
    ...initialConversationState,
    ...binding,
    historyReadOnly: !live,
  };
  for (const event of events) {
    const before = state;
    phase = "sequence";
    state = conversationReducer(before, { type: "runner_event", event, live });
    assert.equal(state.lastSequence, event.seq);
    if (!live) assert(!state.monitorNotice);
    if (event.type === "agent.observed") {
      phase = "usage";
      verifySample(before, state, event);
    } else if (event.type === "run.fact") {
      phase = "attempt";
      verifyFact(state, event, live);
    }
  }
  phase = "terminal";
  verifyTerminal(state, events, retry, follow);
  let preview: string | undefined;
  if (follow) {
    phase = "followup";
    const request = state.messages.at(-2);
    const requestIndex = state.facts!.find(
      (f) => f.state === "stopping",
    )?.index;
    const successIndex = state.facts!.find(
      (f) => f.stepId === "s2" && f.state === "succeeded",
    )?.index;
    assert(request?.role === "user" && requestIndex && successIndex);
    preview = inspectFollowup(
      events,
      {
        messageId: request.id,
        text: request.text,
        answer: `#${requestIndex} #${successIndex}`,
      },
      true,
    );
    assert.equal(
      request.text.split("\n").slice(1).join("\n"),
      preview.split("\n").slice(1).join("\n"),
    );
  }
  return {
    preview,
    instances: state.instances,
    facts: state.facts,
    graphs: state.workflows,
  };
}

try {
  const input: unknown = JSON.parse(readFileSync(0, "utf8"));
  assert(
    record(input) &&
      typeof input.sessionId === "string" &&
      input.sessionId.length > 0 &&
      typeof input.threadId === "string" &&
      input.threadId.length > 0 &&
      typeof input.retry === "boolean" &&
      typeof input.follow === "boolean" &&
      (!input.follow || input.retry),
  );
  const binding = { sessionId: input.sessionId, threadId: input.threadId };
  const live = project(
    binding,
    stream(input.events),
    true,
    input.retry,
    input.follow,
  );
  const cold = project(
    binding,
    stream(input.cold),
    false,
    input.retry,
    input.follow,
  );
  phase = "equivalence";
  assert.deepEqual(cold, live);
  console.log("verified");
} catch {
  console.log("failed:", phase);
  process.exitCode = 1;
}
