import assert from "node:assert/strict";
import test from "node:test";
import {
  connect,
  type Probe,
} from "../../../scripts/fixtures/delegation-runner.js";
import {
  checkLocalTool,
  verifyToolEvents,
} from "../../../scripts/fixtures/local-tool-replay.js";
import { localWire } from "./fixtures/local-wire.js";

test("a tool finishing offline is replayed exactly once across overlapping WebSocket frames", async (t) => {
  const { f, requests, store } = await localWire(t)("local_tool");
  f.socket.close();
  const first = connect(f);
  let second: Probe | undefined;
  let duplicateBaseline: ReturnType<typeof store.listEvents> | undefined;
  try {
    await first.ready();
    const result = await checkLocalTool(
      first,
      f.codex,
      async (offline) => {
        await first.close();
        await offline();
        second = connect(f);
        await second.ready();
        return second;
      },
      "gpt-5-codex",
      async () => {
        await f.codex.listModels();
      },
      {
        beforeDuplicateReplay: async () => {
          const session = store.listSessions(f.workspace)[0];
          duplicateBaseline = store.listEvents(session.id, 0);
        },
      },
    );
    assert(result.before > 0 && result.recovered > 1);
    assert.deepEqual(requests(), ["thread/start", "turn/start"]);
    const session = store.listSessions(f.workspace)[0];
    const { events } = store.listEvents(session.id, 0);
    const running = events.find(
      (e) => e.type === "activity.updated" && e.payload.status === "running",
    )!;
    const binding = store.bindings.latest(session.id)!;
    const verify = (rows: typeof events) =>
      verifyToolEvents(
        rows,
        running.seq,
        running.turnId!,
        running.itemId!,
        binding.nativeId,
      );
    verify(events);
    assert(duplicateBaseline);
    assert.deepEqual(
      store
        .listEvents(session.id, 0)
        .events.map((event) => [event.seq, event.type]),
      duplicateBaseline.events.map((event) => [event.seq, event.type]),
    );
    // A progress note cannot stand in for a missing, repeated or spliced final item.
    const answer = events.find(
      (e) => e.type === "message.delta" && e.seq > running.seq,
    )!;
    assert.throws(() => verify(events.filter((e) => e !== answer)));
    assert.throws(() => verify([...events, answer]));
    assert.throws(() =>
      verify(
        events.map((e) => (e === answer ? { ...e, itemId: "progress" } : e)),
      ),
    );
  } finally {
    await first.close();
    await second?.close();
  }
});
