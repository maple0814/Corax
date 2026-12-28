import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  isCoraxEvent,
  isImplementation,
  remoteRef,
  type CoraxCommand,
  type CoraxEvent,
} from "@corax/protocol";
import { client, coldProcesses } from "./fixtures/cold-processes.js";
import { waitForMessage } from "./fixtures/runner-server.js";
import { prefix, separator } from "../src/security/history-visibility.js";

test(
  "same-name API models keep connection identity and confirmed context on A → B → A across three Runner processes, with node feedback only in the submitted question",
  { timeout: 60000 },
  async (t) => {
    const fixture = coldProcesses(true, "same-name");
    t.after(fixture.cleanup);
    const local = { historySource: "corax" } as const;
    const targets = new Map<string, string>();
    let sessionId!: string, threadId!: string;
    const calls: unknown[] = [];
    const history: string[] = [];
    const receipts: {
      command: Extract<CoraxCommand, { type: "turn.send" }>;
      turnId: string;
    }[] = [];
    let events: CoraxEvent[] = [];
    let followup = "";
    for (const [stage, site, question] of [
      ["local-seed", "east", "remember MARBLE"],
      ["local-resume", "west", undefined],
      ["local-reopen", "east", "continue both"],
    ] as const)
      await fixture.boot(stage, async (socket) => {
        const text = question ?? followup;
        assert(text);
        const send = client(socket);
        if (stage === "local-seed") {
          for (const name of ["east", "west"]) {
            const saved = await send({
              type: "provider.manage",
              action: "save",
              name,
              baseUrl: "https://" + name + ".invalid/v1",
              key: randomUUID(),
            });
            assert(saved.ok, saved.error?.code);
            const entry = saved.providers?.providers.find(
              (p) => p.name === name,
            );
            assert(entry);
            targets.set(name, remoteRef(entry.id, "same"));
          }
          assert.notEqual(targets.get("east"), targets.get("west"));
          const first = await send({ type: "session.create", ...local });
          assert(first.sessionId && first.threadId);
          sessionId = first.sessionId;
          threadId = first.threadId;
        }
        const list = await send({ type: "provider.manage", action: "list" });
        assert.deepEqual(
          list.providers?.providers.map((p) => remoteRef(p.id, p.models[0])),
          [...targets.values()],
        );
        const current = await send({
          type: "session.open",
          ...local,
          sessionId,
        });
        assert.equal(current.continuation, "local");
        assert.equal(current.threadId, threadId);
        const replay = async () => {
          const result = await send({
            type: "session.replay",
            ...local,
            sessionId,
            lastSeq: 0,
          });
          assert(result.replayComplete && result.events?.length);
          assert(
            result.events.every(
              (e) => e.sessionId === sessionId && e.threadId === threadId,
            ),
          );
          return result.events;
        };
        if (events.length) assert.deepEqual(await replay(), events);
        for (const previous of receipts)
          assert.equal((await send(previous.command)).turnId, previous.turnId);
        const main = targets.get(site)!;
        const other = targets.get(site === "east" ? "west" : "east")!;
        const command: Extract<CoraxCommand, { type: "turn.send" }> = {
          type: "turn.send",
          ...local,
          sessionId,
          messageId: randomUUID(),
          text,
          main,
        };
        let prompt = text;
        if (history.length) {
          const preview = await send({
            type: "agent.handoff",
            ...local,
            sessionId,
            target: main,
          });
          assert(preview.handoff && preview.handoff.target === main);
          assert.equal(preview.handoff.summary, history.join("\n"));
          assert.equal((await send(command)).error?.code, "handoff_required");
          command.handoff = preview.handoff.digest;
          assert.equal(
            (await send({ ...command, main: other })).error?.code,
            "binding_changed",
          );
          assert.deepEqual(fixture.calls(), calls);
          prompt =
            prefix +
            JSON.stringify({ history: preview.handoff.summary }) +
            separator +
            text;
        }
        const terminal = waitForMessage(
          socket,
          (m) =>
            isCoraxEvent(m.event) &&
            ["turn.completed", "turn.failed"].includes(m.event.type),
        );
        const [result, done] = await Promise.all([send(command), terminal]);
        assert(result.ok && result.turnId && result.threadId === threadId);
        assert(
          isCoraxEvent(done.event) &&
            done.event.type === "turn.completed" &&
            done.event.turnId === result.turnId,
        );
        assert.equal(done.event.payload.main, main);
        receipts.push({ command, turnId: result.turnId });
        assert.equal((await send(command)).turnId, result.turnId);
        calls.push({ stage, site, model: "same", prompt });
        assert.deepEqual(fixture.calls(), calls);
        if (stage === "local-seed") {
          assert(
            (
              await send({
                type: "diagram.generate",
                sessionId,
                basis: "latest",
                files: ["service.mjs"],
              })
            ).ok,
          );
          const report = (await replay()).find(
            (e) => e.type === "diagram.created",
          )?.payload;
          assert(isImplementation(report) && report.basis === result.turnId);
          const node = report.actions.findIndex(
            (a) => a.to === "credit" && a.from === "settle" && a.line === 5,
          );
          assert(node >= 0);
          const review = { id: report.id, node, decision: "missing" } as const;
          assert(
            (await send({ type: "diagram.review", sessionId, ...review })).ok,
          );
          assert.deepEqual(
            (await replay())
              .filter((e) => e.type === "diagram.reviewed")
              .map((e) => e.payload),
            [review],
          );
          followup = `我在图中标记了这处遗漏。请核对实现并补上缺失的逻辑。 · 实现版本 ${report.createdAt} · ${report.id.slice(0, 12)} · service.mjs:5 · settle · ${report.files[0].digest.slice(0, 12)} · #${node + 1}\n重复回调不能重复记账 RAVEN`;
        }
        events = await replay();
        assert.deepEqual(
          events
            .filter((e) => e.type === "turn.started")
            .map((e) => e.payload.main),
          receipts.map((r) => r.command.main),
        );
        assert.deepEqual(
          events
            .filter((e) => e.type === "message.created")
            .map((e) => e.payload.text),
          receipts.map((r) => r.command.text),
        );
        assert.deepEqual(
          (
            await send({ type: "session.list", page: { limit: 5 } })
          ).sessions?.map((s) => s.id),
          [sessionId],
        );
        history.push("User: " + text + "\nAssistant: reply from " + site);
      });
    assert.deepEqual(fixture.calls(), calls);
  },
);
