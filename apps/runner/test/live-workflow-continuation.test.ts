import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import {
  defaultPolicy,
  isContextAudit,
  isCoraxEvent,
  isPlanView,
  isWorkflowGraph,
  record,
  type CoraxEvent,
} from "@corax/protocol";
import { client, coldProcesses } from "./fixtures/cold-processes.js";
import { waitForMessage } from "./fixtures/runner-server.js";

test(
  "a reviewed digest reaches the live main once and a new model after local restart",
  { timeout: 60000 },
  async (t) => {
    const f = coldProcesses(true);
    t.after(f.cleanup);
    let sessionId!: string, threadId!: string, expected!: string;
    let log: CoraxEvent[] = [];
    const local = { historySource: "corax" as const };
    const turns = [
      "/corax orchestrate verify fixture digest",
      "cite the run evidence",
      "continue normally",
      "recall the run evidence",
    ].map((text, i) => ({
      ...local,
      type: "turn.send" as const,
      text,
      messageId: randomUUID(),
      selection: {
        id: i === 3 ? "local-b" : "local-a",
        effort: "medium" as const,
      },
    }));
    const ids: string[] = [];
    for (const stage of [
      "local-seed",
      "local-resume",
      "local-reopen",
    ] as const) {
      await f.boot(stage, async (socket) => {
        const send = client(socket);
        const replay = async () => {
          const res = await send({
            ...local,
            type: "session.replay",
            sessionId,
            lastSeq: 0,
          });
          assert(res.ok && res.replayComplete && res.events?.length);
          assert(
            res.events.every(
              (e) => e.sessionId === sessionId && e.threadId === threadId,
            ),
          );
          assert.deepEqual(res.events.slice(0, log.length), log);
          return res.events;
        };
        const open = async () => {
          const before = f.calls();
          const opened = await send({
            ...local,
            type: "session.open",
            sessionId,
          });
          assert(
            opened.ok &&
              opened.threadId === threadId &&
              opened.continuation === "local",
          );
          assert.deepEqual(await replay(), log);
          for (const [i, id] of ids.entries())
            assert.equal((await send({ ...turns[i], sessionId })).turnId, id);
          const preview = await send({
            ...local,
            type: "agent.handoff",
            sessionId,
            target: "codex",
          });
          assert(
            preview.ok &&
              preview.handoff?.summary.includes(expected.split(":")[0]),
          );
          assert.deepEqual(f.calls(), before);
          assert.deepEqual(await replay(), log);
        };
        const wait = (type: CoraxEvent["type"]) =>
          waitForMessage(
            socket,
            (m) =>
              isCoraxEvent(m.event) &&
              m.event.sessionId === sessionId &&
              m.event.type === type,
          );
        const turn = async (i: number, through: number) => {
          const terminal = wait("turn.completed");
          const [res, end] = await Promise.all([
            send({ ...turns[i], sessionId }),
            terminal,
          ]);
          assert(
            res.ok && res.turnId && res.threadId === threadId,
            JSON.stringify(res.error),
          );
          assert(isCoraxEvent(end.event) && end.event.turnId === res.turnId);
          ids.push(res.turnId);
          const renewed = await replay();
          const delta = renewed.slice(log.length);
          assert.equal(
            delta.filter((e) => e.type === "message.created").length,
            1,
          );
          assert.equal(
            delta
              .filter((e) => e.type === "message.delta")
              .map((e) => e.payload.delta)
              .join(""),
            i === 0 ? "" : i === 2 ? "continued" : expected,
          );
          const audit = delta.find((e) => e.type === "turn.starting")?.payload
            .context;
          assert(isContextAudit(audit));
          assert.equal(audit.historyThroughSeq, through);
          log = renewed;
        };
        if (stage !== "local-seed") await open();
        if (stage === "local-reopen") return;
        assert((await send({ type: "models.list" })).ok);
        if (stage === "local-resume") {
          await turn(3, log.at(-1)!.seq);
          return;
        }
        assert(
          (
            await send({
              type: "policy.set",
              policy: {
                ...defaultPolicy,
                mode: "manual",
                participation: "coordinate",
                report: "manual",
              },
            })
          ).ok,
        );
        const created = await send({ ...local, type: "session.create" });
        assert(created.ok && created.sessionId && created.threadId);
        sessionId = created.sessionId;
        threadId = created.threadId;
        await turn(0, 0);
        const plan = log.find((e) => e.type === "plan.revised")?.payload;
        assert(isPlanView(plan), log.map((e) => e.type).join(","));
        const { revisionId, hash } = plan.revision;
        const scope = { sessionId, revisionId, hash };
        const run = { ...scope, type: "run.start" as const };
        assert.equal((await send(run)).error?.code, "run_refused");
        assert(
          (await send({ ...scope, type: "plan.review", decision: "approved" }))
            .ok,
        );
        const graph = wait("workflow.graph");
        const [start] = await Promise.all([send(run), graph]);
        assert(start.ok);
        assert.equal((await send(run)).error?.code, "run_refused");
        log = await replay();
        const receipt = log.find((e) => e.type === "workflow.graph");
        assert(receipt && isWorkflowGraph(receipt.payload));
        const g = receipt.payload;
        assert.equal(g.revisionId, revisionId);
        assert.equal(g.hash, hash);
        assert.equal(g.status, "completed");
        assert.equal(g.artifacts.length, 1);
        assert.equal(g.artifacts[0].action, "verified");
        assert.equal(
          g.artifacts[0].sha256,
          createHash("sha256").update('{"type":"module"}').digest("hex"),
        );
        assert.equal(
          log.filter(
            (e) => e.type === "run.fact" && e.payload.state === "dispatch",
          ).length,
          1,
        );
        expected = [
          g.runId,
          revisionId,
          hash,
          g.status,
          g.nodes[0].evidence,
          1,
        ].join(":");
        await open();
        await turn(1, receipt.seq);
        await turn(2, 0);
      });
    }
    const calls = f.calls();
    assert(calls.every(record));
    assert.deepEqual(
      calls.map((c) => [c.stage, c.method, c.model]),
      [
        ["local-seed", "thread/start", undefined],
        ...Array.from({ length: 3 }, () => [
          "local-seed",
          "turn/start",
          "local-a",
        ]),
        ["local-resume", "thread/start", undefined],
        ["local-resume", "turn/start", "local-b"],
      ],
    );
    assert.notEqual(calls[0].threadId, calls[4].threadId);
    assert.deepEqual(
      calls.filter((c) => c.method === "turn/start").map((c) => c.turnId),
      ids,
    );
  },
);
