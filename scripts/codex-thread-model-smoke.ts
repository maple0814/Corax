import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { isObservation, record, type CoraxEvent } from "@corax/protocol";
import type { CodexNotification } from "../apps/runner/src/codex/app-server.js";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";

const selected = "sunhub/gpt-6.2-astra",
  primary = "sunhub/gpt-6.3-astra";
let phase = "startup";
async function main() {
  assert.equal(process.argv.length, 2);
  await withDelegationRunner(
    async ({ command, events, wait }, codex, workspace) => {
      let invalid = false;
      const fail = () => {
        invalid = true;
      };
      const markers = [randomUUID().slice(0, 8), randomUUID().slice(0, 8)];
      assert.notEqual(markers[0], markers[1]);
      const inputs: unknown[] = [];
      const starts: unknown[] = [],
        stops: unknown[] = [];
      const textOnly = (item: unknown) =>
        record(item) &&
        ["userMessage", "agentMessage", "reasoning"].some(
          (t) => item.type === t,
        );
      function observe({ method, params: p }: CodexNotification) {
        const { threadId, turn, item } = p;
        if (method === "turn/started" || method === "turn/completed") {
          if (
            !record(turn) ||
            typeof turn.id !== "string" ||
            typeof threadId !== "string"
          )
            return fail();
          if (method === "turn/started") starts.push([threadId, turn.id]);
          else {
            if (
              turn.status !== "completed" ||
              (turn.items !== undefined &&
                (!Array.isArray(turn.items) || !turn.items.every(textOnly)))
            )
              return fail();
            stops.push([threadId, turn.id]);
          }
        }
        if (method !== "item/started" && method !== "item/completed") return;
        if (!textOnly(item) || !record(item)) return fail();
        if (method === "item/started" && item.type === "userMessage") {
          if (
            !Array.isArray(item.content) ||
            !item.content.length ||
            !item.content.every(
              (c) =>
                record(c) && c.type === "text" && typeof c.text === "string",
            )
          )
            return fail();
          const text = item.content.map((c) => c.text).join("");
          inputs.push([
            threadId,
            p.turnId,
            ...markers.map((m) => text.includes(m)),
          ]);
        }
      }
      codex.on("request", fail);
      codex.on("notification", observe);
      try {
        phase = "catalog";
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        const { models } = await command({ type: "models.list" });
        const option = models?.find((m) => m.id === selected);
        assert(option && models?.some((m) => m.id === primary));
        const selection = {
          id: selected,
          ...(option.defaultEffort ? { effort: option.defaultEffort } : {}),
        };
        const create = async () => {
          const { sessionId, threadId } = await command({
            type: "session.create",
          });
          assert(
            sessionId &&
              threadId &&
              codex.threadModel(threadId) === primary &&
              !invalid,
          );
          return { sessionId, threadId };
        };
        phase = "create";
        const groups = [await create(), await create()];
        assert(
          groups[0].threadId !== groups[1].threadId &&
            groups[0].sessionId !== groups[1].sessionId,
        );
        const pairs: string[][] = [];
        let samples = 0;
        for (let i = 0; i < 4; i++) {
          const index = i % 2;
          const { sessionId, threadId } = groups[index];
          const expected = index === 0 ? selected : primary;
          const text =
            i < 2
              ? "No tools, no files. Remember this reference and reply with just the reference: " +
                markers[index]
              : "No tools, no files. Return only the reference in my first message in this conversation.";
          phase = "send_" + i;
          assert(!invalid);
          const { turnId } = await command({
            type: "turn.send",
            sessionId,
            text,
            messageId: randomUUID(),
            ...(i === 0 ? { selection } : {}),
          });
          assert(turnId && !pairs.some((row) => row[1] === turnId));
          pairs.push([threadId, turnId]);
          const scope = () => events.filter((e) => e.turnId === turnId);
          const terminal = (e: CoraxEvent) =>
            ["turn.completed", "turn.failed", "turn.interrupted"].includes(
              e.type,
            );
          phase = "terminal_" + i;
          await wait(() => invalid || scope().some(terminal), 90000);
          assert(!invalid);
          assert.deepEqual(starts, pairs);
          assert.deepEqual(stops, pairs);
          assert.equal(inputs.length, i + 1);
          assert.deepEqual(inputs[i], [threadId, turnId, i === 0, i === 1]);
          phase = "identity_" + i;
          assert.equal(codex.threadModel(groups[0].threadId), selected);
          assert.equal(codex.threadModel(groups[1].threadId), primary);
          const rows = scope();
          assert(
            rows.every(
              (e) => e.sessionId === sessionId && e.threadId === threadId,
            ),
          );
          assert.deepEqual(
            rows
              .filter((e) => e.type === "turn.started" || terminal(e))
              .map((e) => [e.type, e.payload.model]),
            [
              ["turn.started", expected],
              ["turn.completed", expected],
            ],
          );
          phase = "response_" + i;
          assert.equal(
            rows
              .filter((e) => e.type === "message.delta")
              .map((e) => e.payload.delta)
              .join("")
              .trim(),
            markers[index],
          );
          phase = "usage_" + i;
          const observed = rows
            .filter((e) => e.type === "agent.observed")
            .map((e) => e.payload);
          assert(
            observed.length > 0 &&
              observed.every(
                (o) =>
                  isObservation(o) &&
                  o.kind === "usage" &&
                  !o.origin &&
                  o.nativeThread === threadId &&
                  o.nativeTurn === turnId,
              ),
          );
          samples += observed.length;
          assert.deepEqual(readdirSync(workspace), [".corax"]);
          assert(
            !events.some((e) => /^(approval|run|activity|plan)\./.test(e.type)),
          );
          console.log(
            "verified turn",
            i + 1,
            expected,
            "samples",
            observed.length,
          );
        }
        phase = "replay";
        const { sessions } = await command({ type: "session.list" });
        assert.equal(sessions?.length, 2);
        let count = 0;
        for (const { sessionId, threadId } of groups) {
          assert(
            sessions?.some(
              (s) => s.id === sessionId && s.threadId === threadId,
            ),
          );
          const replay: CoraxEvent[] = [];
          let lastSeq = 0;
          for (let i = 0; i < 16; i++) {
            const page = await command({
              type: "session.replay",
              sessionId,
              lastSeq,
            });
            assert(
              page.events &&
                page.nextSeq !== undefined &&
                page.nextSeq > lastSeq,
            );
            replay.push(...page.events);
            lastSeq = page.nextSeq;
            if (page.replayComplete) break;
            assert(i < 15);
          }
          assert(replay.every((e) => e.threadId === threadId));
          assert.deepEqual(
            replay,
            events.filter((e) => e.sessionId === sessionId),
          );
          count += replay.length;
        }
        assert(
          !invalid &&
            count === events.length &&
            starts.length === 4 &&
            stops.length === 4,
        );
        console.log({
          groups: 2,
          threads: 2,
          turns: 4,
          samples,
          events: count,
          files: 0,
        });
        phase = "cleanup";
      } finally {
        codex.off("request", fail);
        codex.off("notification", observe);
      }
    },
  );
}
main().catch(() => {
  console.error("thread model probe failed:", phase);
  process.exitCode = 1;
});
