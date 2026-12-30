import { apiResponseFixture } from "./api-response-fixture.js";
import assert from "node:assert/strict";
import test from "node:test";
import { remoteRef, type CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { sessionTotals } from "../src/features/conversation/session-meter.js";
import {
  instanceContext,
  instanceTotal,
  modelWindow,
} from "../src/features/conversation/model-meter.js";
import {
  currentInstance,
  activeTotals,
} from "../src/features/conversation/active-meter.js";
import {
  estimateRate,
  encodingFor,
} from "../src/features/conversation/use-meter-speed.js";
const id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const api = {
  source: "api",
  status: "running",
  model: "gpt-4o",
  main: remoteRef(id, "gpt-4o"),
};
const native = {
  source: "native",
  nativeThread: "native",
  status: "running",
  main: "codex",
  model: "gpt-4o",
};
const receipt = (output: number) => ({
  model: api.model,
  usage: { input: 100, output, total: 100 + output, cachedInput: 30 },
});
const observed = (output: number) => ({
  kind: "api",
  version: 1,
  responses: [receipt(output)],
});
function fixture() {
  let state = {
    ...initialConversationState,
    sessionId: "session",
    threadId: "thread",
  } as typeof initialConversationState;
  const history: CoraxEvent[] = [];
  function send(
    type: CoraxEvent["type"],
    payload: Record<string, unknown>,
    turnId = "turn",
    itemId?: string,
  ) {
    const seq = history.length + 1;
    const event: CoraxEvent = {
      version: 1,
      eventId: `event-${seq}`,
      sessionId: "session",
      threadId: "thread",
      turnId,
      seq,
      type,
      payload,
      itemId,
      occurredAt: new Date(seq * 500).toISOString(),
    };
    history.push(event);
    state = conversationReducer(state, {
      type: "runner_event",
      event,
      live: true,
    });
    return event;
  }
  function replay() {
    let next = fixture().state();
    for (const event of history)
      for (let copy = 0; copy < 2; copy++)
        next = conversationReducer(next, {
          type: "runner_event",
          event,
          live: false,
        });
    return next;
  }
  return {
    send,
    state: () => state,
    replay,
    totals: () => sessionTotals(state.meter!),
    pause: () => {
      state = conversationReducer(state, { type: "meter_paused" });
    },
  };
}
test("300 API turns survive recent-row eviction, duplicate delivery and full replay", () => {
  const f = fixture();
  for (let i = 0; i < 300; i++) {
    const turn = `turn-${i}`;
    f.send("turn.started", api, turn);
    f.send("agent.observed", observed(20), turn);
    f.send("turn.completed", {}, turn);
  }
  assert.equal(f.state().turnUsages.length, 256);
  assert.equal(f.totals().total, 36000);
  assert.equal(f.totals().cachedInput, 9000);
  assert.deepEqual(sessionTotals(f.replay().meter!), f.totals());
  f.send("turn.started", api, "missing");
  f.send("turn.completed", {}, "missing");
  assert.equal(f.totals().partial, true);
  assert.equal(f.totals().total, 36000);
  assert.equal(f.totals().cachedInput, undefined);
});
test("live speed uses public text even with fast provider counters and reconciles without double counting", async () => {
  const f = fixture();
  f.send("turn.started", api);
  const delta = (n: number, item = "answer") =>
    f.send(
      "message.delta",
      { delta: "token ", apiSample: receipt(n) },
      "turn",
      item,
    );
  delta(2);
  delta(12);
  assert.equal(f.totals().total, 112);
  const samples = f.state().meter!.sampling!;
  assert.equal(await estimateRate(samples.segments, samples.model), 4);
  assert.equal(
    activeTotals(
      currentInstance(f.state(), true),
      undefined,
      samples.provisional,
    )?.total,
    112,
  );
  assert.equal(f.replay().meter?.sampling, undefined);
  delta(14, "next");
  assert.equal(f.state().meter?.sampling?.segments.length, 1);
  f.pause();
  assert.equal(f.state().meter?.sampling, undefined);
  delta(17);
  f.send("item.started", {}, "turn", "tool");
  assert.equal(f.state().meter?.sampling, undefined);
  delta(18);
  f.send("agent.observed", observed(21));
  f.send("agent.observed", observed(80));
  assert.equal(f.totals().total, 121);
  f.send("turn.completed", {});
  assert.equal(f.state().meter?.sampling, undefined);
  assert.deepEqual(sessionTotals(f.replay().meter!), f.totals());
});
test("native child with same model and turn id cannot replace main readings; compaction retires context only", () => {
  const f = fixture();
  f.send("turn.started", native);
  const usage = (thread: string, total: number) =>
    f.send("agent.observed", {
      version: 1,
      kind: "usage",
      nativeThread: thread,
      nativeTurn: "turn",
      usage: {
        input: 80,
        output: 5,
        window: 200,
        total,
        cumulativeInput: 80,
        cumulativeOutput: total - 80,
      },
    });
  usage("native", 100);
  for (const thread of ["childA", "childB"]) {
    f.send("agent.observed", {
      version: 1,
      kind: "child",
      nativeThread: thread,
      nativeTurn: "turn",
      parent: "native",
      model: "gpt-4o",
      status: "running",
    });
    usage(thread, 300);
  }
  assert.equal(f.state().turnUsages.length, 1);
  assert.equal(f.totals().total, 100);
  assert.deepEqual(
    f.state().instances?.map((r) => instanceTotal(r)),
    [100, 300, 300],
  );
  f.send("message.delta", { delta: "one" }, "turn", "a");
  usage("native", 105);
  usage("native", 110);
  assert.equal(f.state().meter?.sampling?.segments.length, 1);
  f.send("agent.observed", {
    kind: "compacted",
    version: 1,
    nativeThread: "native",
    nativeTurn: "turn",
  });
  assert.equal(f.totals().total, 110);
  assert.equal(f.state().turnUsages.length, 0);
  assert.equal(f.state().meter?.sampling, undefined);
  assert.equal(instanceContext(f.state().instances!.at(-1)!), undefined);
  usage("native", 130);
  assert.equal(f.totals().total, 130);
  assert.deepEqual(sessionTotals(f.replay().meter!), f.totals());
});
test("interrupt clears partial streaming data, does not count commentary or late samples", () => {
  const f = fixture();
  f.send("turn.started", api);
  f.send(
    "message.delta",
    { publicProgress: true, delta: "progress" },
    "turn",
    "comment",
  );
  assert.equal(f.state().meter?.sampling, undefined);
  f.send(
    "message.delta",
    { apiSample: receipt(2), delta: "ok" },
    "turn",
    "answer",
  );
  f.send("turn.interrupt_requested", {});
  assert.equal(f.totals().total, undefined);
  f.send("turn.interrupted", {});
  f.send("agent.observed", observed(22));
  assert.equal(f.totals().total, undefined);
});
test("window precedence, exact encoding and local counts on public text only", async () => {
  const config = { catalogWindow: 900, manualWindow: 500 };
  assert.equal(modelWindow("gpt-4o", config, 800)?.window, 800);
  assert.equal(modelWindow("gpt-4o", config)?.window, 900);
  assert.equal(modelWindow("gpt-4o", { manualWindow: 500 })?.window, 128000);
  assert.equal(modelWindow("alias", { manualWindow: 500 })?.window, 500);
  assert.equal(modelWindow("foo/gpt-4o"), undefined);
  assert.equal(encodingFor("foo/gpt-4o"), "o200k_base");
  const segments = [
    { at: 100, text: "start" },
    { at: 1100, text: "hello world" },
  ];
  assert.equal(await estimateRate(segments, "gpt-4o"), 2);
  assert.equal(await estimateRate(segments, "gpt-4"), 2);
  assert.equal(await estimateRate(segments, "deepseek-chat"), 2);
});

test("handoff is counted once on success; failure preserves the first verified receipt", () => {
  const first = { ...receipt(2), model: "requested-alias" };
  const second = { ...receipt(4), model: "requested-alias" };
  const done = apiResponseFixture([first, second], first);
  assert.equal(sessionTotals(done.current().meter!).total, 206);
  const f = apiResponseFixture([], first);
  f.emit(
    "turn.failed",
    { status: "failed", code: "provider_response" },
    "api-turn",
  );
  const totals = sessionTotals(f.current().meter!);
  assert.equal(totals.total, 102);
  assert.equal(totals.partial, true);
  assert.equal(totals.cachedInput, undefined);
});
test("interleaved same-model workers never populate the foreground readings", () => {
  const f = fixture();
  f.send("turn.started", native);
  const sample = (name: string, output: number, input = 80) =>
    f.send("agent.observed", {
      kind: "usage",
      version: 1,
      nativeThread: name,
      nativeTurn: "child",
      usage: {
        input: 50,
        total: input + output,
        cumulativeInput: input,
        cumulativeOutput: output,
        window: 100,
      },
    });
  for (const name of ["a", "b"])
    f.send("agent.observed", {
      kind: "child",
      version: 1,
      nativeThread: name,
      nativeTurn: "child",
      parent: "native",
      model: "gpt-4o",
      status: "running",
    });
  sample("a", 10);
  sample("b", 12);
  sample("a", 30);
  sample("b", 25);
  assert.equal(currentInstance(f.state(), true)?.thread, "native");
  assert.equal(activeTotals(currentInstance(f.state(), true)), undefined);
  assert.equal(f.state().meter?.sampling, undefined);
  assert.equal(currentInstance(f.state(), false), undefined);
  f.send("turn.interrupt_requested", {});
  assert.equal(currentInstance(f.state(), true), undefined);
});
test("foreground usage subtracts the prior native snapshot, follows the running turn, and clears on completion", () => {
  const f = fixture();
  for (const [turn, n] of [
    ["one", 1],
    ["two", 2],
  ] as const) {
    f.send("turn.started", native, turn);
    assert.equal(activeTotals(currentInstance(f.state(), true)), undefined);
    f.send(
      "agent.observed",
      {
        version: 1,
        kind: "usage",
        nativeThread: "native",
        nativeTurn: turn,
        usage: {
          input: 80,
          total: n * 100,
          window: 200,
          cumulativeInput: n * 80,
          cumulativeOutput: n * 20,
          cumulativeCachedInput: n * 30,
        },
      },
      turn,
    );
    const totals = activeTotals(
      currentInstance(f.state(), true),
      f.state().meter?.baseline,
    );
    assert.equal(totals?.total, 100);
    assert.equal(totals?.cachedInput, 30);
    f.send("turn.completed", {}, turn);
    assert.equal(currentInstance(f.state(), true), undefined);
  }
  assert.equal(f.totals().total, 200);
  f.send("turn.started", api, "other");
  f.send("agent.observed", observed(9), "other");
  assert.equal(activeTotals(currentInstance(f.state(), true))?.total, 109);
  assert.equal(f.totals().total, 309);
});
