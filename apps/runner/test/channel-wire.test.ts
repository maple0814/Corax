import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isCoraxCommandResultEnvelope } from "@corax/protocol";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";

test("channel management crosses the authenticated bridge without starting a conversation", async (t) => {
  const f = await openFixture();
  t.after(() => f.close());
  const result: unknown = await sendCommand(f, randomUUID(), {
    type: "channel.manage",
    action: "list",
  });
  assert(isCoraxCommandResultEnvelope(result));
  assert(result.ok && "channels" in result);
  assert.deepEqual(result.channels, {
    version: 1,
    action: "list",
    pending: false,
    entries: [],
  });
  const id = randomUUID();
  const cmd = { type: "channel.manage", action: "cleanup" } as const;
  const first = await sendCommand(f, id, cmd);
  assert(first.ok);
  assert.deepEqual(await sendCommand(f, id, cmd), first);
  const conflict = await sendCommand(f, id, {
    type: "channel.manage",
    action: "disable",
    kind: "lark",
    expected: randomUUID(),
  });
  assert.equal(conflict.error?.code, "request_id_conflict");
  assert.equal(f.codex.threadStarts, 0);
  assert.equal(f.codex.turnStarts, 0);
});
