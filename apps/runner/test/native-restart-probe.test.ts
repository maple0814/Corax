import assert from "node:assert/strict";
import test from "node:test";
import { PassThrough } from "node:stream";
import { nativeRestartScenario } from "../../../scripts/fixtures/native-restart-scenario.js";
import {
  boundedRestartGroup,
  isRestartFrame,
} from "../../../scripts/fixtures/native-restart-contract.js";
import { restartPipes } from "../../../scripts/fixtures/native-restart-process.js";

test(
  "unconfirmed input reaches the offline process before Runner crash but stays out of the next model request",
  { skip: process.platform !== "darwin", timeout: 45000 },
  async () => {
    assert.deepEqual(await nativeRestartScenario("unconfirmed"), {
      runners: 3,
      natives: 2,
      blockedSpawns: 0,
      modelRequests: 0,
      simulatedRequests: 2,
      confirmedTurns: 1,
    });
  },
);

test(
  "active Corax turn survives Runner crash as unfinished history and continues once on the selected second model",
  { skip: process.platform !== "darwin", timeout: 45000 },
  async () => {
    assert.deepEqual(await nativeRestartScenario("active"), {
      runners: 3,
      natives: 2,
      blockedSpawns: 0,
      modelRequests: 0,
      simulatedRequests: 2,
      confirmedTurns: 2,
    });
  },
);

test(
  "native restart probe preserves a real stopped process across Runner SIGKILL, refuses recovery and opens only after exit",
  { skip: process.platform !== "darwin", timeout: 45000 },
  async () => {
    assert.deepEqual(await nativeRestartScenario("synthetic"), {
      runners: 3,
      natives: 2,
      blockedSpawns: 0,
      modelRequests: 0,
    });
  },
);
test("native restart IPC requires a bounded kernel identity and a zero-start rejection", () => {
  const active = { version: 1, type: "active", token: "a".repeat(48) };
  assert(isRestartFrame(active));
  assert(isRestartFrame({ version: 1, type: "input-read" }));
  assert(!isRestartFrame({ ...active, type: "input-read" }));
  assert(!isRestartFrame({ ...active, token: "a".repeat(49) }));
  assert(!isRestartFrame({ ...active, token: "g".repeat(48) }));
  assert(!isRestartFrame({ ...active, extra: true }));
  assert(isRestartFrame({ version: 1, type: "allowed" }));
  assert(!isRestartFrame({ ...active, type: "allowed" }));
  assert(
    isRestartFrame({
      version: 1,
      type: "rejected",
      spawns: 0,
      code: "persistence_native_process_active",
    }),
  );
  assert(
    !isRestartFrame({
      version: 1,
      type: "rejected",
      spawns: 1,
      code: "persistence_native_process_active",
    }),
  );
  assert(
    !isRestartFrame({
      version: 1,
      type: "ready",
      pid: 2,
      port: 1234,
      methods: 2,
      group: [],
    }),
  );
  const members = Array.from({ length: 20 }, (_, i) => ({
    pid: i + 10,
    parent: 2,
    stamp: `stamp-${i}`,
  }));
  const group = boundedRestartGroup(29, members);
  assert.equal(group.length, 16);
  assert.deepEqual(group[0], members[19]);
  assert.throws(
    () => boundedRestartGroup(50, members),
    /restart_identity_unverified/,
  );
  assert(
    isRestartFrame({
      version: 1,
      type: "ready",
      pid: 29,
      port: 1234,
      methods: 2,
      group,
    }),
  );
});
test("native restart bounds inherited pipes after a child exits", async () => {
  const stream = new PassThrough();
  stream.resume();
  await assert.rejects(restartPipes([stream], 30), /restart_pipes_timeout/);
  assert(stream.destroyed);
});
for (const [phase, signal] of [
  ["before-seed", "SIGINT"],
  ["after-recover", "SIGTERM"],
] as const) {
  test(
    `active restart ${signal} at ${phase} prevents the pending turn and reclaims processes`,
    { skip: process.platform !== "darwin", timeout: 45000 },
    async () => {
      const before = process.listenerCount(signal);
      await assert.rejects(
        nativeRestartScenario("active", { phase, signal }),
        /native_restart_interrupted/,
      );
      assert.equal(process.listenerCount(signal), before);
    },
  );
}
for (const phase of ["starting", "ready", "paused"] as const) {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    test(
      `native restart ${signal} during ${phase} stops before another stage and reclaims its native group`,
      {
        skip: process.platform !== "darwin",
        timeout: 30000,
      },
      async () => {
        const before = [
          process.listenerCount("SIGINT"),
          process.listenerCount("SIGTERM"),
        ];
        await assert.rejects(
          nativeRestartScenario("synthetic", { phase, signal }),
          /native_restart_interrupted/,
        );
        assert.deepEqual(
          [process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")],
          before,
        );
      },
    );
  }
}
