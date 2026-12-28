import assert from "node:assert/strict";
import type { CoraxEvent } from "@corax/protocol";
import { connect, type Probe } from "./delegation-runner.js";
import { probeReason } from "./probe-wait.js";
import { coldModels } from "./local-cold-contract.js";
import { openLocalHistory, replay } from "./local-cold-history.js";
import type { localColdProject } from "./local-cold-project.js";
import type { bootRestart } from "./native-restart-process.js";

export function activeLocalRestart(
  project: ReturnType<typeof localColdProject>,
  mode: "active" | "unconfirmed",
  check: (point: "before-seed" | "after-recover" | undefined) => void,
) {
  let partial = "";
  let sessionId = "",
    threadId = "",
    turnId = "";
  let history: CoraxEvent[] = [];
  const command = () => ({
    type: "turn.send" as const,
    historySource: "corax" as const,
    sessionId,
    messageId: "first-send",
    text: "Remember the amber constraint",
    selection: { id: coldModels[0], effort: "medium" as const },
  });
  const unconfirmed = mode === "unconfirmed";
  async function seed(
    probe: Probe,
    allow: () => Promise<void>,
    child: ReturnType<typeof bootRestart>,
  ) {
    ({ sessionId, threadId } = await openLocalHistory(
      probe,
      "seed",
      "",
      "",
      [],
    ));
    await allow();
    if (unconfirmed) {
      const pending = probe
        .command(command())
        .then(() => "unexpected_ack", probeReason);
      await child.take("input-read");
      await probe.wait(
        () => probe.events.some((e) => e.type === "turn.starting"),
        4000,
      );
      history = [...probe.events];
      assert.deepEqual(
        history.map((e) => e.type),
        ["session.started", "message.created", "turn.starting"],
      );
      assert.equal(history[1].payload.text, command().text);
      assert.equal(history[1].payload.messageId, command().messageId);
      assert(
        history.every(
          (e) =>
            !e.turnId && e.sessionId === sessionId && e.threadId === threadId,
        ),
      );
      return { pending };
    }
    const ack = await probe.command(command());
    assert(
      ack.turnId && ack.sessionId === sessionId && ack.threadId === threadId,
    );
    turnId = ack.turnId;
    await probe.wait(
      () =>
        probe.events.some(
          (e) => e.turnId === turnId && e.type === "message.delta",
        ),
      4000,
    );
    history = await replay(probe, sessionId, threadId);
    assert.deepEqual(
      history
        .filter((e) => e.type.startsWith("turn."))
        .map((e) => [e.type, e.turnId, e.payload.model]),
      [
        ["turn.starting", undefined, undefined],
        ["turn.started", turnId, coldModels[0]],
      ],
    );
    assert.equal(history.filter((e) => e.type === "message.created").length, 1);
    partial = history
      .filter((e) => e.type === "message.delta" && e.turnId === turnId)
      .map((e) => e.payload.delta)
      .join("");
    assert(
      partial.startsWith("partial") &&
        "partial answer in progress".startsWith(partial),
    );
  }
  async function recover(probe: Probe, allow: () => Promise<void>) {
    const log = await replay(probe, sessionId, threadId);
    assert.deepEqual(log.slice(0, -1), history);
    assert.equal(log.at(-1)?.type, "session.status");
    assert.equal(log.at(-1)?.turnId, undefined);
    assert.deepEqual(log.at(-1)?.payload, {
      status: "interrupted",
      reason: "runner_restart",
    });
    for (let i = 0; i < 2; i++) {
      await openLocalHistory(probe, "reopen", sessionId, threadId, log);
      if (unconfirmed) await probe.command(command(), "turn_state_unknown");
      else assert.equal((await probe.command(command())).turnId, turnId);
    }
    await probe.command(
      { ...command(), text: "changed" },
      "request_id_conflict",
    );
    assert.deepEqual(await replay(probe, sessionId, threadId), log);
    assert.equal(probe.events.length, 0);
    const request = {
      ...command(),
      messageId: "continue-send",
      text: unconfirmed
        ? "Answer only this new question"
        : "Continue the unfinished answer",
      selection: { id: coldModels[1], effort: "medium" as const },
    };
    await allow();
    const next = await probe.command(request);
    assert(
      next.turnId &&
        next.turnId !== turnId &&
        next.sessionId === sessionId &&
        next.threadId === threadId,
    );
    await probe.wait(
      () =>
        probe.events.some(
          (e) => e.type === "turn.completed" && e.turnId === next.turnId,
        ),
      4000,
    );
    assert.equal((await probe.command(request)).turnId, next.turnId);
    if (unconfirmed) await probe.command(command(), "turn_state_unknown");
    const final = await replay(probe, sessionId, threadId);
    assert.deepEqual(final.slice(0, log.length), log);
    const added = final.slice(log.length);
    assert.deepEqual(
      added
        .filter((e) => e.type.startsWith("turn."))
        .map((e) => [e.type, e.turnId]),
      [
        ["turn.starting", undefined],
        ["turn.started", next.turnId],
        ["turn.completed", next.turnId],
      ],
    );
    assert.equal(
      added.find((e) => e.type === "turn.started")?.payload.model,
      coldModels[1],
    );
    assert.deepEqual(
      added
        .filter((e) => e.type === "message.created")
        .map((e) => e.payload.text),
      [request.text],
    );
    assert.equal(
      added
        .filter((e) => e.type === "message.delta")
        .map((e) => e.payload.delta)
        .join(""),
      unconfirmed
        ? "new question only"
        : JSON.stringify([
            "continued",
            `User: ${command().text}\nAssistant: [unfinished response]\n${partial}`,
          ]),
    );
    return final.length;
  }
  async function run(
    stage: "seed" | "recover",
    child: ReturnType<typeof bootRestart>,
    port: number,
  ) {
    const { token } = await child.take("active");
    const allow = async () => {
      check(stage === "seed" ? "before-seed" : undefined);
      child.send("allow-turn");
      await child.take("allowed");
      check(stage === "recover" ? "after-recover" : undefined);
    };
    const client = project.plan(
      `${stage}-client`,
      "websocket_client",
      `ws://127.0.0.1:${port}/ws`,
    );
    const probe = connect({
      port,
      token,
      host: "127.0.0.1",
      close: async () => {},
    });
    let pending: Promise<string> | undefined;
    try {
      await probe.ready();
      project.update(client, {
        status: "created",
        expectedIdentity: { port, pid: process.pid },
      });
      let total: number;
      if (stage === "recover") total = await recover(probe, allow);
      else {
        pending = (await seed(probe, allow, child))?.pending;
        total = history.length;
      }
      await child.take("turn-request");
      assert.equal(child.turnRequests(), 1);
      return total;
    } finally {
      await probe.close();
      project.update(client, { status: "removed" });
      if (pending) assert.equal(await pending, "socket_closed");
    }
  }
  return { run };
}
