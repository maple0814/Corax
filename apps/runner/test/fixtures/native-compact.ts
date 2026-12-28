import { strict as assert } from "node:assert";
import type { TestContext } from "node:test";
import { publicHistory } from "../../src/context/public-history.js";
import { evidence } from "../../src/server/diagram-evidence.js";
import { setup } from "./continuity.js";

export async function fixture(t: TestContext) {
  const f = setup();
  t.after(f.cleanup);
  const accepted: string[] = [],
    requests: string[] = [];
  const agent = Object.assign(f.agent, {
    providerInstanceId: "codex:" + "ab".repeat(16),
    nativePlan: true,
    nativeCompact: true,
    threadModel: () => "fixture",
    acceptCompact: (id: string, turnId: string) => {
      accepted.push(id + ":" + turnId);
    },
    startCompact: async (id: string) => {
      requests.push(id);
    },
  });
  let r = f.launch();
  t.after(() => r.close());
  const created = await r.send({ type: "session.create" });
  const sessionId = created.sessionId!,
    threadId = created.threadId!;
  const request = {
    type: "turn.send",
    sessionId,
    messageId: "compact-1",
    text: " /compact ",
  } as const;
  const events = () => r.store.listEvents(sessionId, 0).events;
  const start = (id = "ct", owner = threadId) =>
    r.notify("turn/started", {
      threadId: owner,
      turn: { id, status: "inProgress" },
    });
  const item = (completed = false, id = "one", turnId = "ct") =>
    r.notify(completed ? "item/completed" : "item/started", {
      threadId,
      turnId,
      item: { type: "contextCompaction", id },
    });
  const seed = async (text = "Remember blue") => {
    const { turnId } = await r.send({
      ...request,
      messageId: "seed-" + agent.turnStarts,
      text,
    });
    assert(turnId);
    r.notify("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: "answer",
      delta: "blue",
    });
    r.notify("item/completed", {
      threadId,
      turnId,
      item: {
        type: "commandExecution",
        id: "test",
        status: "completed",
        command: "node --test seed.test.js",
        exitCode: 0,
      },
    });
    r.finish(threadId, turnId);
    return turnId;
  };
  const restart = () => {
    r.close();
    r = f.launch();
    return r;
  };
  const basis = () =>
    evidence(r.store, sessionId, threadId, {
      type: "diagram.generate",
      sessionId,
      basis: "latest",
      files: [],
    }).basis;
  const transfer = () =>
    publicHistory(r.store, sessionId, threadId, "transfer");
  const usage = (n: number) =>
    r.notify("thread/tokenUsage/updated", {
      threadId,
      turnId: "ct",
      tokenUsage: {
        last: { inputTokens: n },
        total: { totalTokens: n + 20 },
        modelContextWindow: 256,
      },
    });
  return {
    agent,
    accepted,
    requests,
    r,
    sessionId,
    threadId,
    request,
    events,
    start,
    item,
    seed,
    restart,
    basis,
    transfer,
    usage,
    workspace: f.workspace,
  };
}
