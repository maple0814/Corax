import assert from "node:assert/strict";
import test from "node:test";
import {
  ColdFailure,
  coldModels,
  isColdCounts,
  isColdFrame,
  isColdInput,
} from "../../../scripts/fixtures/local-cold-contract.js";
import { runF1 } from "../../../scripts/fixtures/f1-scenario.js";
import { runLocalCold } from "../../../scripts/fixtures/local-cold-scenario.js";

test(
  "F1 keeps one group through stop, workspace switch, active Runner crash and receipt-only reopen",
  { timeout: 60000, skip: process.platform !== "darwin" },
  async () => {
    const evidence = await runF1("synthetic");
    assert.equal(evidence.turns, 6);
    assert.equal(evidence.receipts, 8);
    assert.equal(evidence.nativeHistory, 0);
  },
);
test(
  "roundtrip switches A to B to A across restarts, then only replays all three receipts",
  { timeout: 60000 },
  async () => {
    const result = await runLocalCold("synthetic", "roundtrip");
    assert.equal(result.processes, 4);
    assert.equal(result.nativeHistory, 0);
    assert.deepEqual(
      result.counts.map((c) => [
        c.model,
        c.threads,
        c.turns,
        c.echoes,
        c.priorAnswerInputs,
      ]),
      [
        [coldModels[0], 1, 1, 1, 0],
        [coldModels[1], 1, 1, 1, 1],
        [coldModels[0], 1, 1, 1, 1],
        [null, 0, 0, 0, 0],
      ],
    );
    assert.equal(
      new Set(result.counts.slice(0, 3).map((c) => c.carrier)).size,
      3,
    );
  },
);

test(
  "roundtrip fails when A cannot recall B's new input on return",
  { timeout: 60000 },
  async () => {
    await assert.rejects(
      runLocalCold("wrong-answer", "roundtrip"),
      (e: unknown) => e instanceof ColdFailure && e.reason === "answer",
    );
  },
);

test(
  "a single approved checksum survives a model change across three processes without native history",
  { timeout: 60000 },
  async () => {
    const { counts } = await runLocalCold("synthetic", "workflow");
    assert.deepEqual(
      counts.map((c) => [
        c.threads,
        c.turns,
        c.history,
        c.markerInputs,
        c.priorAnswerInputs,
        !!c.workflowDigest,
      ]),
      [
        [1, 1, 0, 0, 0, false],
        [1, 1, 0, 0, 0, true],
        [0, 0, 0, 0, 0, false],
      ],
    );
    assert.notEqual(counts[0].model, counts[1].model);
    assert(isColdCounts(counts[1]));
    for (const workflowDigest of [null, "private", 1, "a".repeat(65)])
      assert(!isColdCounts({ ...counts[1], workflowDigest }));
  },
);
for (const [mode, reason] of [
  ["wrong-scope", "proposal"],
  ["wrong-answer", "answer"],
] as const)
  test(
    `workflow cold probe stops at ${mode} and does not advance`,
    { timeout: 60000 },
    async () => {
      await assert.rejects(
        runLocalCold(mode, "workflow"),
        (e: unknown) => e instanceof ColdFailure && e.reason === reason,
      );
    },
  );

test(
  "local cold probe crosses three real Runner processes with the offline CLI and preserves local history",
  { timeout: 60000 },
  async () => {
    const result = await runLocalCold("synthetic");
    assert.equal(result.processes, 3);
    assert.equal(result.nativeHistory, 0);
    assert.deepEqual(
      result.counts.map((c) => [c.threads, c.turns, c.inputs]),
      [
        [1, 1, 1],
        [1, 1, 1],
        [0, 0, 0],
      ],
    );
  },
);
for (const [mode, reason] of [
  ["wrong-answer", "answer"],
  ["history", "native_history"],
  ["exit", "native_failure"],
  ["late-tool", "tool"],
] as const) {
  test(
    `local cold probe stops and cleans up after ${mode} without starting the next stage`,
    { timeout: 60000 },
    async () => {
      await assert.rejects(
        runLocalCold(mode),
        (error: unknown) =>
          error instanceof ColdFailure && error.reason === reason,
      );
    },
  );
}
test("local cold IPC rejects malformed, unbounded and unversioned messages", () => {
  assert(isColdInput({ version: 1, type: "snapshot", id: 0 }));
  assert(isColdFrame({ version: 1, type: "failure", reason: "tool" }));
  for (const value of [
    null,
    {},
    { version: 1, type: "crash", pid: 1 },
    { version: 2, type: "stop" },
    { version: 1, type: "snapshot", id: 9 },
  ])
    assert(!isColdInput(value));
  for (const value of [
    null,
    {},
    { version: 1, type: "failure", reason: "private detail" },
    { version: 1, type: "ready", port: 0, token: "a".repeat(48), nativePid: 3 },
  ])
    assert(!isColdFrame(value));
});
