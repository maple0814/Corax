import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { record, supports, type CoraxCommand } from "@corax/protocol";
import type { CodexNotification } from "../apps/runner/src/codex/app-server.js";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";

let phase = "start";
async function main() {
  assert(process.argv.length === 2 && process.platform === "darwin");
  await withDelegationRunner(
    async ({ command, events, wait }, codex, workspace) => {
      phase = "profile";
      const { profile } = await command({ type: "agent.profile" });
      assert(supports(profile, "plan") && !supports(profile, "workspaceWrite"));
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      const { sessionId, threadId } = await command({ type: "session.create" });
      assert(sessionId && threadId);
      const model = codex.threadModel(threadId);
      assert(model);
      const settings: string[] = [],
        starts: string[] = [],
        inputs: string[] = [];
      const plans = new Map<string, string>();
      const ends = new Map<string, string>();
      let invalid = false;
      const fail = () => {
        invalid = true;
      };
      function observe({ method, params: p }: CodexNotification) {
        if (method === "thread/settings/updated") {
          const s = p.threadSettings;
          if (p.threadId !== threadId || !record(s)) return fail();
          const mode = record(s.collaborationMode)
            ? s.collaborationMode.mode
            : s.collaborationMode;
          if (mode !== "plan" && mode !== "default") {
            console.log(
              "unrecognized settings fields",
              Object.keys(s).filter((k) =>
                /mode|collaboration|sandbox|approval/i.test(k),
              ),
            );
            return fail();
          }
          settings.push(mode);
          return;
        }
        if (
          ![
            "turn/started",
            "turn/completed",
            "item/started",
            "item/completed",
          ].includes(method)
        )
          return;
        if (p.threadId !== threadId) return fail();
        const { turn, item, turnId } = p;
        if (method.startsWith("turn/")) {
          if (!record(turn) || typeof turn.id !== "string") return fail();
          if (method === "turn/started") starts.push(turn.id);
          else if (turn.status === "completed" && !ends.has(turn.id))
            ends.set(turn.id, turn.status);
          else fail();
          return;
        }
        if (
          !record(item) ||
          typeof turnId !== "string" ||
          !["plan", "userMessage", "agentMessage", "reasoning"].some(
            (t) => t === item.type,
          )
        )
          return fail();
        if (method !== "item/completed") return;
        if (item.type === "plan") {
          if (
            plans.has(turnId) ||
            typeof item.text !== "string" ||
            !item.text.trim()
          )
            return fail();
          plans.set(turnId, item.text);
        }
        if (item.type === "userMessage") {
          if (
            !Array.isArray(item.content) ||
            item.content.length !== 1 ||
            !record(item.content[0]) ||
            item.content[0].type !== "text" ||
            typeof item.content[0].text !== "string" ||
            item.content[0].text.includes("/plan")
          )
            return fail();
          inputs.push(turnId);
        }
      }
      codex.on("notification", observe);
      codex.on("request", fail);
      try {
        const turns: string[] = [];
        const prompts = [
          "/plan No tools or files. Propose a very short two-step plan for sorting three printed cards numbered 3,1,2 by hand. State a check for the final order. No questions.",
          "Do not use any tools or files. Reply only with the three numbers in ascending order, separated by commas.",
        ];
        for (const [index, text] of prompts.entries()) {
          phase = "start_" + index;
          const request: CoraxCommand = {
            type: "turn.send",
            sessionId,
            text,
            messageId: randomUUID(),
          };
          const { turnId } = await command(request);
          assert(turnId && !turns.includes(turnId));
          turns.push(turnId);
          phase = "terminal_" + index;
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
          assert(!invalid && ends.get(turnId) === "completed");
          const started = scope().filter((e) => e.type === "turn.started");
          assert(
            started.length === 1 &&
              started[0].payload.nativeThread === threadId &&
              started[0].payload.model === model &&
              started[0].payload.nativeMode ===
                (index === 0 ? "plan" : undefined),
          );
          assert(
            scope().filter((e) => e.type === "turn.completed").length === 1,
          );
          phase = "content_" + index;
          const deltas = scope().filter((e) => e.type === "message.delta");
          const answer = deltas.map((e) => e.payload.delta).join("");
          if (!index) {
            const plan = plans.get(turnId)?.trim();
            assert(plan && answer.split(plan).length === 2);
          } else
            assert(
              !plans.has(turnId) &&
                answer.replaceAll(/\s/g, "").endsWith("1,2,3"),
            );
          assert.equal((await command(request)).turnId, turnId);
          assert.deepEqual(readdirSync(workspace), [".corax"]);
          console.log(
            index ? "default" : "plan",
            "completed; public segments",
            deltas.length,
          );
        }
        phase = "evidence";
        assert.deepEqual(settings, ["plan", "default"]);
        assert.deepEqual(starts, turns);
        assert.deepEqual(inputs, turns);
        assert.deepEqual(
          events
            .filter((e) => e.type === "message.created")
            .map((e) => e.payload.text),
          prompts,
        );
        assert(
          !events.some((e) => /^(approval|run|activity|plan)\./.test(e.type)),
        );
        assert(
          events.every(
            (e) => e.sessionId === sessionId && e.threadId === threadId,
          ),
        );
        phase = "replay";
        const page = await command({
          type: "session.replay",
          sessionId,
          lastSeq: 0,
        });
        assert(page.replayComplete && !invalid);
        assert.deepEqual(page.events, events);
        console.log({
          model,
          settings,
          groups: 1,
          threads: 1,
          turns: turns.length,
          plans: plans.size,
          events: events.length,
          files: 0,
        });
        phase = "cleanup";
      } finally {
        codex.off("notification", observe);
        codex.off("request", fail);
      }
    },
  );
}
main().catch(() => {
  console.error("native Plan probe failed:", phase);
  process.exitCode = 1;
});
