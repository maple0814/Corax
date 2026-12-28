import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { type CoraxCommand, type CoraxEvent } from "@corax/protocol";
import {
  observe,
  terminal,
  verifyReplay,
} from "./fixtures/continuity-observer.js";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";

let phase = "startup";
type LiveProject = {
  workspace: string;
  pid: number;
  sessionId: string;
  threadId: string;
  unchanged: () => boolean;
};
function isolated(events: CoraxEvent[], other?: string) {
  if (!other) return true;
  const output = events
    .filter((e) => e.type === "message.delta")
    .map((e) => e.payload.delta)
    .join("");
  return !output.includes(other) && !JSON.stringify(events).includes(other);
}
async function project(marker: string, other?: string, parent?: LiveProject) {
  await withDelegationRunner(async (probe, codex, workspace) => {
    const { command, events, wait } = probe;
    const native = observe(marker, other);
    codex.on("notification", native.notification);
    codex.on("request", native.fail);
    try {
      phase = "create";
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      const pid = codex.identity?.pid;
      assert(pid && pid > 1);
      assert.deepEqual((await command({ type: "session.list" })).sessions, []);
      if (parent)
        assert(
          workspace !== parent.workspace &&
            pid !== parent.pid &&
            parent.unchanged(),
        );
      const { sessionId, threadId } = await command({ type: "session.create" });
      assert(sessionId && threadId && codex.threadModel(threadId));
      if (parent)
        assert(sessionId !== parent.sessionId && threadId !== parent.threadId);
      const started: string[] = [];
      const prompts = [
        "No tools, no files. Remember this reference for later and reply only with the reference: " +
          marker,
        "No tools or files. Write a numbered list from 1 to 150. For each number, write the words continuous output on a separate line. Start immediately.",
        "No tools or files. What reference did I ask you to remember in my first message? Reply only with that reference.",
      ];
      if (parent) prompts.splice(1, 1);
      for (const [i, text] of prompts.entries()) {
        phase = "start_" + i;
        const interrupt = !parent && i === 1;
        assert(!native.invalid() && (!parent || parent.unchanged()));
        const request: Extract<CoraxCommand, { type: "turn.send" }> = {
          type: "turn.send",
          sessionId,
          text,
          messageId: randomUUID(),
        } as const;
        const { turnId } = await command(request);
        assert(turnId && !started.includes(turnId));
        started.push(turnId);
        const scope = () => events.filter((e) => e.turnId === turnId);
        const complete = () => scope().some(terminal);
        const stream = () => scope().filter((e) => e.type === "message.delta");
        if (interrupt) {
          phase = "stream";
          await wait(
            () =>
              native.invalid() ||
              complete() ||
              stream().some(
                (e) =>
                  typeof e.payload.delta === "string" && e.payload.delta.trim(),
              ),
            90000,
          );
          assert(
            !native.invalid() && !complete() && !native.finishes.has(turnId),
          );
          phase = "interrupt";
          const ack = await command({ type: "turn.interrupt", sessionId });
          assert(
            ack.turnId === turnId &&
              !("alreadyTerminal" in ack && ack.alreadyTerminal),
          );
        }
        phase = "terminal_" + i;
        await wait(() => native.invalid() || complete(), 90000);
        const outcome = interrupt ? "interrupted" : "completed";
        assert(!native.invalid() && native.finishes.get(turnId) === outcome);
        assert.deepEqual(
          scope()
            .filter(terminal)
            .map((e) => e.type),
          ["turn." + outcome],
        );
        const starts = scope().filter((e) => e.type === "turn.started");
        assert(
          starts.length === 1 &&
            starts[0].payload.messageId === request.messageId &&
            starts[0].payload.nativeThread === threadId,
        );
        const deltas = stream();
        assert(deltas.length > 0);
        if (interrupt) {
          const stops = scope().filter(
            (e) => e.type === "turn.interrupt_requested",
          );
          assert(
            stops.length === 1 &&
              deltas[0].seq < stops[0].seq &&
              stops[0].seq < scope().find(terminal)!.seq,
          );
        } else {
          phase = "answer_" + i;
          assert.equal(
            deltas
              .map((e) => e.payload.delta)
              .join("")
              .trim(),
            marker,
          );
        }
        phase = "receipt_" + i;
        assert(isolated(events, other));
        assert.equal((await command(request)).turnId, turnId);
        assert.equal(
          events.filter((e) => e.type === "message.created").length,
          i + 1,
        );
        console.log(
          "turn",
          i + 1,
          outcome,
          "streamed segments",
          deltas.length,
          "duplicate returned same receipt",
        );
      }
      phase = "native_evidence";
      assert.deepEqual(native.starts, started);
      assert.deepEqual(native.inputTurns, started);
      assert.deepEqual(native.stops, parent ? [] : [started[1]]);
      assert.deepEqual([...native.threads], [threadId]);
      assert.deepEqual(
        native.inputs,
        parent ? [true, false] : [true, false, false],
      );
      assert.equal(events.filter(terminal).length, prompts.length);
      phase = "replay";
      await verifyReplay(probe, sessionId, threadId);
      if (other && !parent) {
        const count = events.length;
        const unchanged = () =>
          !native.invalid() &&
          codex.isRunning &&
          events.length === count &&
          native.starts.length === started.length &&
          native.finishes.size === started.length &&
          native.inputs.length === started.length;
        phase = "other_project";
        await project(other, marker, {
          workspace,
          pid,
          sessionId,
          threadId,
          unchanged,
        });
        phase = "return_project";
        assert(unchanged());
        const opened = await command({ type: "session.open", sessionId });
        assert(
          opened.sessionId === sessionId &&
            opened.threadId === threadId &&
            opened.continuation === "live" &&
            opened.readOnly === false,
        );
        await verifyReplay(probe, sessionId, threadId);
        assert(unchanged());
        console.log(
          "two live projects: distinct bindings, original reopened without a send",
        );
      }
      assert(isolated(events, other));
      assert(!native.invalid());
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      console.log({
        model: codex.threadModel(threadId),
        groups: 1,
        threads: native.threads.size,
        turns: native.starts.length,
        events: events.length,
        matched: true,
        markerInNativeInput: native.inputs,
        files: 0,
      });
      phase = "cleanup";
    } finally {
      codex.off("request", native.fail);
      codex.off("notification", native.notification);
    }
  });
}
async function main() {
  const projects = process.argv[2] === "--projects";
  assert.equal(process.argv.length, projects ? 3 : 2);
  const marker = () => "F1_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const first = marker(),
    second = projects ? marker() : undefined;
  assert.notEqual(first, second);
  await project(first, second);
}
main().catch(() => {
  console.error("continuity probe failed:", phase);
  process.exitCode = 1;
});
