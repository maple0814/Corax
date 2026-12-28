import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { defaultPolicy, type RunFact } from "@corax/protocol";
import { connect } from "../../../scripts/fixtures/delegation-runner.js";
import { observe } from "../../../scripts/fixtures/matrix-native.js";
import { scenario } from "../../../scripts/fixtures/matrix-scenario.js";
import {
  matrixCell,
  matrixFailureFact,
} from "../../../scripts/fixtures/policy-matrix.js";
import {
  ProbeWait,
  probeReason,
} from "../../../scripts/fixtures/probe-wait.js";
import { FakeCodex, openFixture } from "./fixtures/runner-server.js";

const policy = {
  ...defaultPolicy,
  mode: "suggest" as const,
  participation: "adaptive" as const,
  report: "manual" as const,
  parallel: 1,
};
const sample = scenario(policy, true);

test("matrix failure diagnostics retain only a safe state and enum detail", () => {
  const fact: RunFact = {
    runId: "run",
    revisionId: "revision",
    hash: "a".repeat(64),
    index: 1,
    state: "failed",
    detail: "executor_codex_connection",
    file: "/private/workspace/secret.ts",
    sha256: "b".repeat(64),
    identity: "private-identity",
  };
  assert.deepEqual(matrixFailureFact(fact), {
    state: "failed",
    detail: "executor_codex_connection",
  });
  assert.deepEqual(
    matrixFailureFact({ ...fact, detail: "private /workspace/secret" }),
    { state: "failed" },
  );
  assert.deepEqual(matrixFailureFact({ ...fact, detail: "private_enum" }), {
    state: "failed",
  });
  assert.equal(matrixFailureFact(undefined), undefined);
});

function adapter(codex: FakeCodex) {
  codex.models = [
    {
      id: sample.model,
      isDefault: true,
      name: "Test",
      efforts: ["medium"],
      defaultEffort: "medium",
    },
  ];
  return Object.assign(codex, {
    providerInstanceId: "codex:unknown",
    threadModel: () => sample.model,
    generateInThread: async () => {
      throw new Error("unexpected_dispatch");
    },
  });
}

test("matrix waits consume a signalled receipt before the polling tick and stop observing on settlement", async () => {
  const signal = new ProbeWait();
  let ready = false,
    checks = 0;
  const pending = signal.until(
    () => {
      checks++;
      return ready;
    },
    20,
    "events",
  );
  ready = true;
  signal.notify();
  await pending;
  signal.notify();
  assert.equal(checks, 2);
  for (const phase of ["command", "events", "ready"] as const) {
    const late = signal.until(() => false, 5, phase);
    assert.equal(await late.catch(probeReason), `${phase}_timeout`);
    signal.notify();
  }
  for (const reason of ["socket_closed", "socket_error", "protocol"] as const) {
    const transport = new ProbeWait();
    const result = transport.until(() => false, 500, "command");
    transport.notify(reason);
    transport.notify("socket_closed");
    assert.equal(await result.catch(probeReason), reason);
    assert.equal(
      await transport.until(() => true, 50, "events").catch(probeReason),
      reason,
    );
  }
  assert.equal(probeReason(new Error("private")), "unclassified");
});

test("matrix native faults retain only the first safe classification and seal outbound calls before shutdown", async () => {
  for (const [event, reason] of [
    ["request", "native_request"],
    ["diagnostic", "native_protocol"],
    ["exit", "native_exit"],
    ["failed", "turn_failed:httpConnectionFailed"],
    ["invalid", "turn_failed:unclassified"],
    ["interrupted", "interrupted"],
    ["tool", "non_text_item"],
  ] as const) {
    const codex = adapter(new FakeCodex());
    const observer = observe(codex, "thread", sample);
    if (event === "tool")
      codex.emitNotification("item/started", {
        item: { type: "commandExecution" },
      });
    else if (
      event === "failed" ||
      event === "invalid" ||
      event === "interrupted"
    )
      codex.emitNotification("turn/completed", {
        threadId: "thread",
        turn: {
          id: "turn",
          status: event === "interrupted" ? event : "failed",
          error: {
            message: "private",
            codexErrorInfo:
              event === "failed"
                ? { httpConnectionFailed: { detail: "private" } }
                : { private: 1 },
          },
        },
      });
    else codex.emit(event, { message: "private" });
    codex.emit("exit");
    observer.stop();
    assert.equal(observer.reason(), reason);
    assert.deepEqual(codex.eventNames(), []);
    await assert.rejects(
      codex.startTurn("thread", sample.ordinary),
      /matrix_input_refused/,
    );
    assert.equal(codex.turnStarts, 0);
  }
});

test("matrix rejects a two-step revision before review with no dispatch or file, preserving only safe counts", async (t) => {
  const f = await openFixture(() => {});
  t.after(f.close);
  const codex = adapter(f.codex);
  const probe = connect(f);
  const logs: unknown[][] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    logs.push(args);
  });
  try {
    await probe.ready();
    const start = codex.startTurn.bind(codex);
    codex.startTurn = async (threadId, text, selection) => {
      const result = await start(threadId, text, selection);
      const turnId = result.id;
      const first = sample.draft.steps[0];
      const extra = {
        ...first,
        stepId: "s2",
        title: "private title",
        allowedCapabilities: ["read"],
        workspaceScope: [],
        expectedArtifacts: [],
      };
      const delta =
        codex.turnStarts === 1
          ? "READY"
          : JSON.stringify({ ...sample.draft, steps: [first, extra] });
      setImmediate(() => {
        codex.emitNotification("turn/started", {
          threadId,
          turn: { id: turnId },
        });
        codex.emitNotification("item/agentMessage/delta", {
          threadId,
          turnId,
          itemId: "i",
          delta,
        });
        codex.emitNotification("turn/completed", {
          threadId,
          turn: { id: turnId, status: "completed" },
        });
      });
      return result;
    };
    await assert.rejects(
      matrixCell(policy, true)(probe, codex, f.workspace),
      assert.AssertionError,
    );
    assert.equal(codex.turnStarts, 2);
    assert.deepEqual(logs, [
      [
        "fixed draft mismatch",
        { summary: false, risks: 0, steps: 2, changed: [] },
      ],
      [
        "before shutdown:",
        {
          phase: "revision_draft",
          fault: "none_observed",
          sent: 2,
          started: 2,
          completed: 2,
          deltas: 1,
          revisions: 1,
          reviews: 0,
          facts: 0,
        },
      ],
    ]);
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
    assert.equal(
      probe.events.some(
        (e) => e.type === "plan.reviewed" || e.type === "run.fact",
      ),
      false,
    );
    const unknown = {
      type: "run.start",
      sessionId: "unknown",
      revisionId: "none",
      hash: "a".repeat(64),
    } as const;
    assert.equal(
      await probe.command(unknown).catch(probeReason),
      "command_rejected",
    );
  } finally {
    await probe.close();
  }
  assert.equal(
    await probe.command({ type: "session.list" }).catch(probeReason),
    "socket_closed",
  );
});

test("matrix applies the selected model before rejecting a carrier-model mismatch", async (t) => {
  const f = await openFixture(() => {});
  t.after(f.close);
  const codex = adapter(f.codex);
  let checks = 0;
  codex.threadModel = () => {
    checks++;
    return "carrier-model-mismatch";
  };
  const probe = connect(f);
  try {
    await probe.ready();
    await assert.rejects(
      matrixCell(policy, true)(probe, codex, f.workspace),
      assert.AssertionError,
    );
    assert.equal(checks, 1);
    assert.equal(codex.turnStarts, 1);
    assert.deepEqual(codex.selections, [
      { id: sample.model, effort: "medium" },
    ]);
    assert(
      !probe.events.some((event) =>
        [
          "turn.completed",
          "plan.revised",
          "plan.reviewed",
          "run.fact",
        ].includes(event.type),
      ),
    );
    assert(probe.events.some((event) => event.type === "message.created"));
    assert(probe.events.some((event) => event.type === "turn.started"));
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
  } finally {
    await probe.close();
  }
  assert.equal(
    await probe.command({ type: "session.list" }).catch(probeReason),
    "socket_closed",
  );
});
