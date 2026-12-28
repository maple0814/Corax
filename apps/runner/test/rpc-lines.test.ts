import assert from "node:assert/strict";
import { once } from "node:events";
import { PassThrough } from "node:stream";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { readRpcLines } from "../src/codex/rpc-lines.js";

test("stdio order is independent of UTF-8 and line boundaries across multiple startup replies", async () => {
  const bytes = Buffer.from("first\n甲\nsecond\n乙\nend\n");
  for (const cut of [0, 5, 6, 7, 9, 10, 14, 17, bytes.length]) {
    const stream = new PassThrough();
    const delivered: string[] = [];
    const end = once(stream, "end");
    readRpcLines(
      stream,
      (line) => {
        if (line === "first" || line === "second") {
          void Promise.resolve()
            .then(() => Promise.resolve())
            .then(() => {
              delivered.push(line);
            });
          return "turn/start";
        }
        delivered.push(line);
      },
      () => assert.fail("unexpected overflow"),
    );
    stream.write(bytes.subarray(0, cut));
    stream.end(bytes.subarray(cut));
    await end;
    // EOF concerns the source. Let the final read's pending replies drain.
    await setImmediate();
    assert.deepEqual(
      delivered,
      ["first", "甲", "second", "乙", "end"],
      `cut ${cut}`,
    );
  }
});

test("overflow drops only the offending line; disconnect discards the paused tail", async () => {
  const stream = new PassThrough();
  const observed: number[] = [];
  let errors = 0;
  readRpcLines(
    stream,
    (line) => {
      observed.push(line.length);
      if (line === "reply") return "turn/start";
    },
    () => {
      errors++;
    },
  );
  const limit = 4 * 1024 * 1024;
  const full = "x".repeat(limit);
  stream.write(full + "\n" + full);
  stream.write("y");
  stream.write("z\nvalid\nreply\nlate\n");
  assert(stream.isPaused());
  stream.destroy();
  await setImmediate();
  assert.equal(errors, 1);
  assert.deepEqual(observed, [limit, 5, 5]);
});
