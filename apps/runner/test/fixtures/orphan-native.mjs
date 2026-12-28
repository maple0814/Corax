// Test-only process group. The member exits on its own after losing its leader.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";

assert(process.send && process.connected);
const mode = process.argv[2];
if (mode === "owner") {
  process.disconnect();
} else if (mode === "member") {
  process.send({ ready: true });
  process.on("disconnect", () => setTimeout(() => process.exit(0), 1500));
  setTimeout(() => process.exit(1), 8000).unref();
} else {
  assert.equal(mode, "native");
  const child = fork(new URL(import.meta.url), ["member"], {
    env: {},
    execArgv: [],
    silent: true,
  });
  await once(child, "message");
  process.send({ memberPid: child.pid });
  process.on("disconnect", () => child.kill());
  process.on("message", (message) => {
    if (message === "leave") {
      child.disconnect();
      child.unref();
      process.exit(0);
    }
  });
}
