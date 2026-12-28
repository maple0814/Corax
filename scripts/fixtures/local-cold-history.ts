import assert from "node:assert/strict";
import type { CoraxEvent } from "@corax/protocol";
import type { Probe } from "./delegation-runner.js";
import { ColdFailure, type ColdStage } from "./local-cold-contract.js";

export async function replay(
  probe: Probe,
  sessionId: string,
  threadId: string,
) {
  const events: CoraxEvent[] = [];
  let lastSeq = 0;
  for (let i = 0; i < 16; i++) {
    const page = await probe.command({
      type: "session.replay",
      sessionId,
      historySource: "corax",
      lastSeq,
    });
    assert(page.events && page.nextSeq !== undefined);
    events.push(...page.events);
    assert(
      events.every((e) => e.sessionId === sessionId && e.threadId === threadId),
    );
    if (page.replayComplete) return events;
    assert(page.nextSeq > lastSeq);
    lastSeq = page.nextSeq;
  }
  throw new ColdFailure("assertion");
}

export async function openLocalHistory(
  probe: Probe,
  stage: ColdStage,
  sessionId: string,
  threadId: string,
  history: CoraxEvent[],
) {
  if (stage === "seed") {
    assert.deepEqual(
      (
        await probe.command({
          type: "session.list",
          page: { limit: 5 },
        })
      ).sessions,
      [],
    );
    const created = await probe.command({
      type: "session.create",
      historySource: "corax",
    });
    assert(created.sessionId && created.threadId);
    sessionId = created.sessionId;
    threadId = created.threadId;
    history = await replay(probe, sessionId, threadId);
    assert.deepEqual(
      history.map((e) => e.type),
      ["session.started"],
    );
  }
  const listed = await probe.command({
    type: "session.list",
    page: { limit: 5 },
  });
  assert.deepEqual(
    listed.sessions?.map((s) => [s.id, s.threadId]),
    [[sessionId, threadId]],
  );
  const opened = await probe.command({
    type: "session.open",
    sessionId,
    historySource: "corax",
  });
  assert(
    opened.threadId === threadId &&
      opened.continuation === "local" &&
      opened.readOnly === false,
  );
  assert.deepEqual(await replay(probe, sessionId, threadId), history);
  return { sessionId, threadId, history };
}
