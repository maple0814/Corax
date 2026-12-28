#!/usr/bin/env node
// The packaged 0.9 runner must never send work while opening the backup.
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const handshake = ["initialize", "initialized"];
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  const expected = handshake.shift();
  const ok = expected !== undefined && method === expected;
  appendFileSync(
    join(dirname(process.execPath), "startup.log"),
    (ok ? expected : "unexpected") + "\n",
  );
  if (!ok) process.exit(1);
  if (expected === "initialize") {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        result: { userAgent: "fixture/0.177.4" },
      }) + "\n",
    );
  }
}
