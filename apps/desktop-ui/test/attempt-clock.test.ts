import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";

test("a dependent local check measures its own execution after a retry in live and replay", () => {
  const { state: fixture } = artifactAttemptFixture();
  const play = (live: boolean) => {
    let state: ConversationUiState = {
      ...initialConversationState,
      sessionId: fixture.sessionId,
      threadId: fixture.threadId,
      plans: fixture.plans,
    };
    const check = () => state.instances!.find((x) => x.fact?.stepId === "c")!;
    for (const payload of fixture.facts!) {
      const seq = payload.index;
      const time = seq < 14 ? seq - 1 : 60 + (seq - 14) / 2;
      const event = {
        version: 1,
        type: "run.fact",
        threadId: fixture.threadId,
        sessionId: fixture.sessionId,
        occurredAt: new Date(time * 1000).toISOString(),
        seq,
        eventId: `event-${seq}`,
        payload,
      };
      assert(isCoraxEvent(event));
      state = conversationReducer(state, { type: "runner_event", event, live });
      assert.equal(check().firstSeq, 1);
      if (seq < 14) assert.equal(check().state, "waiting");
      if (seq === 14) assert.equal(check().state, "running");
    }
    assert.equal(check().state, "completed");
    const times = Object.fromEntries(
      state.instances!.map((row) => [
        row.key,
        Date.parse(row.end!) - Date.parse(row.start),
      ]),
    );
    assert.equal(times[check().key], 1000);
    assert.equal(times["run:a:1"], 4000);
    assert.equal(times["run:a:2"], 4000);
    assert.equal(times["run:b:1"], 5000);
    return state.instances;
  };
  assert.deepEqual(play(true), play(false));
});
