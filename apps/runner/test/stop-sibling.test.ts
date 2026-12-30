import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPolicy,
  isCoraxEvent,
  isRunFact,
  type CoraxEvent,
} from "@corax/protocol";
import { read, setup } from "./fixtures/executor-choice.js";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";

test(
  "stopping guard leaves its same-model sibling available for clarification and holds the main composer until settlement",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const { f, store, sessionId, port, propose } = await setup(
      t,
      false,
      "codex:" + "ab".repeat(16),
    );
    const wait = (predicate: (event: CoraxEvent) => boolean) =>
      waitForMessage(
        f.socket,
        (m) =>
          isCoraxEvent(m.event) &&
          m.event.sessionId === sessionId &&
          predicate(m.event),
      );
    const history = () => store.listEvents(sessionId, 0).events;
    const sends: string[] = [];
    const signals = new Map<string, AbortSignal>();
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    port.generateCandidate = async (prompt, _model, signal, bound) => {
      const id = prompt.includes('"stepId":"guard"') ? "guard" : "notify";
      assert(!signals.has(id));
      signals.set(id, signal);
      bound?.(
        { nativeThread: id, nativeTurn: "same-turn" },
        async (text, before) => {
          before();
          assert(text.includes("clarification"));
          sends.push(id);
          return "accepted";
        },
      );
      if (id === "guard")
        await new Promise<void>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        );
      else await gate;
      return JSON.stringify({ summary: "checked", files: [] });
    };
    assert(
      (
        await sendCommand(f, "manual", {
          type: "policy.set",
          policy: {
            ...defaultPolicy,
            mode: "manual",
            parallel: 2,
            report: "manual",
            participation: "coordinate",
          },
        })
      ).ok,
    );
    const plan = await propose(
      "/corax orchestrate check callback",
      ["guard", "notify"].map((stepId) => ({ ...read, stepId, timeout: 30 })),
    );
    assert(plan);
    const scope = { sessionId, revisionId: plan.revisionId, hash: plan.hash };
    assert(
      (
        await sendCommand(f, "approve", {
          type: "plan.review",
          ...scope,
          decision: "approved",
        })
      ).ok,
    );
    const bound = Promise.all(
      ["guard", "notify"].map((step) =>
        wait(
          (e) =>
            e.type === "run.fact" &&
            e.payload.state === "bound" &&
            e.payload.stepId === step,
        ),
      ),
    );
    try {
      assert((await sendCommand(f, "run", { type: "run.start", ...scope })).ok);
      await bound;
      const attempts = history()
        .filter((e) => e.type === "run.fact" && e.payload.state === "bound")
        .map((e) => e.payload)
        .filter(isRunFact);
      assert.equal(attempts.length, 2);
      assert(attempts.every((x) => x.steer));
      const runId = attempts[0].runId;
      const target = { ...scope, runId, attempt: 1 };
      const stopped = wait(
        (e) =>
          e.type === "run.fact" &&
          e.payload.stepId === "guard" &&
          e.payload.state === "cancelled",
      );
      const stop = {
        ...target,
        type: "attempt.stop",
        stepId: "guard",
      } as const;
      assert((await sendCommand(f, "stop", stop)).ok);
      await stopped;
      assert(signals.get("guard")?.aborted && !signals.get("notify")?.aborted);
      assert(!(await sendCommand(f, "stale-stop", stop)).ok);
      const ask = (stepId: string) => ({
        ...target,
        type: "attempt.steer" as const,
        stepId,
        nativeThread: stepId,
        nativeTurn: "same-turn",
        text: "clarification",
      });
      assert.equal(
        (await sendCommand(f, "late", ask("guard"))).error?.code,
        "steer_refused",
      );
      assert.equal(
        (
          await sendCommand(f, "early", {
            type: "turn.send",
            sessionId,
            text: "not yet",
            messageId: "blocked",
          })
        ).error?.code,
        "run_active",
      );
      assert((await sendCommand(f, "ask", ask("notify"))).ok);
      assert((await sendCommand(f, "ask", ask("notify"))).ok);
      assert.deepEqual(sends, ["notify"]);
      assert(!history().some((e) => e.type === "workflow.graph"));
      const done = wait((e) => e.type === "workflow.graph");
      finish();
      await done;
      const graph = store.workflow(sessionId, runId);
      assert.equal(graph.status, "failed");
      assert.deepEqual(
        graph.nodes.map((n) => [n.stepId, n.state]),
        [
          ["guard", "cancelled"],
          ["notify", "succeeded"],
        ],
      );
      assert.equal(
        history().filter(
          (e) => e.type === "run.fact" && e.payload.state === "dispatch",
        ).length,
        2,
      );
      assert.deepEqual(
        history()
          .filter((e) => e.type === "attempt.steering")
          .map((e) => [e.payload.stepId, e.payload.status]),
        [
          ["notify", "pending"],
          ["notify", "accepted"],
        ],
      );
      assert(!(await sendCommand(f, "after", ask("notify"))).ok);
      const next = await sendCommand(f, "next", {
        type: "turn.send",
        sessionId,
        text: "What did notify find?",
        messageId: "follow-up",
      });
      assert(next.ok && next.turnId, next.error?.code);
      assert.equal(next.sessionId, sessionId);
    } finally {
      finish();
    }
  },
);
