import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  isCoraxCommandResultEnvelope,
  MAX_COMMAND_TEXT_BYTES,
  remoteRef,
  workbenchCapabilities,
} from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";

test("v1 frames cannot grant a capability, change a live session or dispatch an unsupported native mode", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const { sessionId } = await sendCommand(f, "group", {
    type: "session.create",
  });
  assert(sessionId);
  const replay = { type: "session.replay", sessionId, lastSeq: 0 } as const;
  const before = await sendCommand(f, "before", replay);
  assert(
    isCoraxCommandResultEnvelope(before) && before.ok && before.events?.length,
  );
  let count = 0;
  async function raw(fields: object) {
    const requestId = `case-${++count}`;
    const reply = waitForMessage(
      f.socket,
      (value) => value.requestId === requestId,
    );
    f.socket.send(JSON.stringify({ version: 1, requestId, ...fields }));
    const result = await reply;
    assert(isCoraxCommandResultEnvelope(result));
    return result;
  }
  const ordinary = { type: "turn.send", sessionId, text: "hello" };
  for (const version of [2, "1", null]) {
    const result = await raw({ version, command: ordinary });
    assert.equal(result.error?.code, "unsupported_protocol_version");
  }
  const capabilityInjection = workbenchCapabilities.map((capability) => ({
    ...ordinary,
    profile: {
      version: 1,
      runtime: "codex",
      runtimeVersion: "0.177.4",
      instanceId: "codex:forged",
      capabilities: [capability],
    },
  }));
  for (const command of [
    { ...ordinary, text: 7 },
    { ...ordinary, text: "界".repeat(Math.ceil(MAX_COMMAND_TEXT_BYTES / 3)) },
    { ...ordinary, sessionId: "a".repeat(129) },
    { ...ordinary, permissions: "all" },
    ...capabilityInjection,
    (() => {
      const executor = remoteRef(randomUUID(), "worker");
      return {
        ...ordinary,
        text: "/corax orchestrate inspect",
        executor,
        secondExecutor: executor,
      };
    })(),
    { type: "session.create", nativePersistence: "persistent" },
    { type: "agent.profile", workspaceWrite: true },
  ])
    assert.equal(
      (await raw({ command })).error?.code,
      "invalid_command_envelope",
    );
  for (const text of ["/plan inspect", "/review", "/compact"])
    assert.equal(
      (await raw({ command: { ...ordinary, text } })).error?.code,
      "capability_unavailable",
    );
  const accepted = await raw({
    command: { type: "agent.profile" },
    annotation: { workspaceWrite: true },
  });
  assert(
    accepted.ok &&
      accepted.profile &&
      accepted.profile.capabilities.includes("readOnly"),
  );
  assert(!accepted.profile.capabilities.includes("workspaceWrite"));
  const after = await sendCommand(f, "after", replay);
  assert(isCoraxCommandResultEnvelope(after) && after.ok);
  assert.deepEqual(after.events, before.events);
  assert.equal(f.codex.threadStarts, 1);
  assert.equal(f.codex.turnStarts, 0);
  assert.equal(f.codex.interruptCalls, 0);
  assert.deepEqual(f.codex.serverResponses, []);
});
