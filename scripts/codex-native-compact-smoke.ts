import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { record, supports, type CoraxCommand } from "@corax/protocol";
import type { CodexNotification } from "../apps/runner/src/codex/app-server.js";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";

let phase = "start";
const order: string[] = [];
async function main() {
  assert(process.argv.length === 2 && process.platform === "darwin");
  await withDelegationRunner(
    async ({ command, events, wait }, codex, workspace) => {
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      const { profile } = await command({ type: "agent.profile" });
      assert(
        supports(profile, "compact") && !supports(profile, "workspaceWrite"),
      );
      const { sessionId, threadId } = await command({ type: "session.create" });
      assert(sessionId && threadId && codex.threadModel(threadId));
      const marker = "CARD_" + randomUUID().replaceAll("-", "").slice(0, 16);
      const starts: string[] = [],
        ends: string[] = [],
        inputs: boolean[] = [];
      let invalid = false,
        itemId: string | undefined,
        compacted = false;
      function fail() {
        invalid = true;
      }
      function observe({ method, params: p }: CodexNotification) {
        if (
          ![
            "turn/started",
            "turn/completed",
            "item/started",
            "item/completed",
            "thread/tokenUsage/updated",
            "thread/compacted",
          ].includes(method)
        )
          return;
        if (p.threadId !== threadId) return fail();
        const { turn, item } = p;
        if (method.startsWith("turn/")) {
          if (!record(turn) || typeof turn.id !== "string" || !turn.id)
            return fail();
          if (method === "turn/started") {
            if (
              turn.status !== "inProgress" ||
              starts.length !== ends.length ||
              starts.includes(turn.id)
            )
              return fail();
            starts.push(turn.id);
            order.push("start");
          } else {
            if (turn.status !== "completed" || starts[ends.length] !== turn.id)
              return fail();
            ends.push(turn.id);
            order.push("end");
          }
          return;
        }
        if (!starts.length || p.turnId !== starts.at(-1)) return fail();
        if (method.startsWith("thread/")) {
          order.push(method === "thread/compacted" ? "legacy" : "usage");
          return;
        }
        if (!record(item) || starts.length !== ends.length + 1) return fail();
        if (starts.length === 2) {
          if (
            item.type !== "contextCompaction" ||
            typeof item.id !== "string" ||
            !item.id
          )
            return fail();
          if (method === "item/started" && !itemId) {
            order.push("compacting");
            itemId = item.id;
          } else if (
            method === "item/completed" &&
            item.id === itemId &&
            !compacted
          ) {
            order.push("compacted");
            compacted = true;
          } else fail();
          return;
        }
        if (
          !["userMessage", "agentMessage", "reasoning"].some(
            (t) => t === item.type,
          )
        )
          return fail();
        if (method === "item/started" && item.type === "userMessage") {
          if (
            !Array.isArray(item.content) ||
            item.content.length !== 1 ||
            !record(item.content[0]) ||
            typeof item.content[0].text !== "string"
          )
            return fail();
          inputs.push(item.content[0].text.includes(marker));
        }
      }
      codex.on("notification", observe);
      codex.on("request", fail);
      try {
        for (const [i, text] of [
          "No tools or files. Keep this card reference for our next task, including after context compaction. Reply only with the reference: " +
            marker,
          "/compact",
          "No tools or files. What was the card reference from the first message? Reply only with that reference.",
        ].entries()) {
          phase = "request_" + i;
          const ready = await command({ type: "session.status", sessionId });
          assert.equal(ready.compactReady, i === 1 ? true : undefined);
          const request: CoraxCommand = {
            type: "turn.send",
            sessionId,
            messageId: randomUUID(),
            text,
          };
          const { turnId } = await command(request);
          assert(turnId);
          phase = "terminal_" + i;
          const scope = () => events.filter((e) => e.turnId === turnId);
          await wait(
            () =>
              invalid ||
              scope().some((e) =>
                ["turn.completed", "turn.failed", "turn.interrupted"].includes(
                  e.type,
                ),
              ),
            90000,
          );
          assert(!invalid && ends[i] === turnId);
          assert.equal((await command(request)).turnId, turnId);
          const begin = scope().filter((e) => e.type === "turn.started");
          const done = scope().filter((e) => e.type === "turn.completed");
          assert(
            begin.length === 1 &&
              done.length === 1 &&
              begin[0].payload.messageId === request.messageId,
          );
          if (i === 1) {
            assert(
              compacted &&
                begin[0].payload.nativeMode === "compact" &&
                done[0].payload.nativeMode === "compact",
            );
            const samples = scope()
              .filter((e) => e.type === "agent.observed")
              .map((e) => e.payload.kind);
            assert.equal(samples.filter((x) => x === "compacted").length, 1);
            assert(samples.includes("usage"));
            assert(
              !scope().some(
                (e) =>
                  e.itemId ||
                  e.type.startsWith("item.") ||
                  e.type === "message.delta",
              ),
            );
            const starting = events.filter(
              (e) => e.type === "turn.starting",
            )[1];
            assert.deepEqual(starting.payload, {
              status: "starting",
              nativeMode: "compact",
            });
            console.log("observations", samples.join(" "));
          } else {
            phase = "answer_" + i;
            assert.equal(
              scope()
                .filter((e) => e.type === "message.delta")
                .map((e) => e.payload.delta)
                .join("")
                .trim(),
              marker,
            );
          }
          assert(
            !invalid &&
              !events.some((e) =>
                /^(approval|run|activity|plan)\./.test(e.type),
              ),
          );
          assert.deepEqual(readdirSync(workspace), [".corax"]);
        }
        phase = "verify";
        assert.deepEqual(starts, ends);
        assert.equal(starts.length, 3);
        assert.deepEqual(inputs, [true, false]);
        const page = await command({
          type: "session.replay",
          sessionId,
          lastSeq: 0,
        });
        assert(
          page.replayComplete &&
            events.every(
              (e) => e.sessionId === sessionId && e.threadId === threadId,
            ),
        );
        assert.deepEqual(page.events, events);
        assert.equal(
          events.filter((e) => e.type === "message.created").length,
          3,
        );
        assert(!invalid);
        console.log({
          model: codex.threadModel(threadId),
          turns: starts.length,
          inputs,
          matched: true,
          events: events.length,
          files: 0,
        });
        phase = "cleanup";
      } finally {
        codex.off("notification", observe);
        codex.off("request", fail);
        console.log(order.join(" "));
      }
    },
  );
}
main().catch(() => {
  console.error("native compact probe failed:", phase);
  process.exitCode = 1;
});
