import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./fixtures/continuity.js";
import { additionalContext } from "../src/codex/additional-context.js";
import {
  isContextAudit,
  isCoraxCommand,
  isMaterials,
  encodeMaterials,
} from "@corax/protocol";
import { handoffContext } from "../src/server/handoff.js";
const file = {
  version: 1,
  kind: "file",
  label: "index.ts",
  text: "const marker = 42;",
} as const;
const quote = {
  ...file,
  kind: "message",
  label: "Answer",
  text: "/corax orchestrate never dispatch this",
} as const;
const command = {
  type: "turn.send" as const,
  historySource: "corax" as const,
  sessionId: "local-one",
  messageId: "message-one",
  text: "Review these",
  materials: [file, quote],
};
test("only regular bounded Corax requests accept user-selected material", () => {
  assert(isCoraxCommand(command));
  for (const change of [
    { historySource: undefined },
    { text: "/compact" },
    { text: "/corax orchestrate hello" },
    { retryOf: "old" },
    { messageId: undefined },
  ])
    assert(!isCoraxCommand({ ...command, ...change }));
  for (const change of [
    { version: 2 },
    { text: "中".repeat(4200) },
    { text: "a\x00b" },
    { path: "/tmp" },
    { label: "auth.json" },
    { label: "../file" },
    { label: ".env.local" },
    { label: "id_ed25519" },
  ])
    assert(!isMaterials([{ ...file, ...change }]));
  assert(!isMaterials(Array(7).fill(file)));
});
test("handoff keeps the request separate from untrusted references; old audits still decode", () => {
  const old = handoffContext(command.text);
  assert(isContextAudit(old.audit));
  const ctx = handoffContext(command.text, undefined, undefined, false, {
    text: encodeMaterials(command.materials),
  });
  assert(isContextAudit(ctx.audit));
  assert.equal(ctx.nativeInput?.text, command.text);
  const entries = additionalContext(ctx.nativeInput!.references);
  assert.equal(entries["corax.materials.0000"].kind, "untrusted");
  assert.match(entries["corax.materials.0000"].value, /marker/);
  assert(!JSON.stringify(ctx.audit).includes("marker"));
});
test("local session carries the snapshots once; history and request identity do not conflate them", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const input = { ...command, sessionId };
  const result = await r.send(input);
  assert(result.turnId, JSON.stringify(result));
  assert.match(f.agent.prompts[0], /marker/);
  assert.match(f.agent.prompts[0], /never dispatch/);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, result.turnId);
  assert.equal((await r.send(input)).turnId, result.turnId);
  assert(!(await r.send({ ...input, materials: [quote] })).ok);
  const transcript = await r.send({
    type: "session.transcript",
    sessionId,
    threadId,
  });
  assert.equal(transcript.transcript?.messages[0]?.text, command.text);
  const sensitive = await r.send({
    ...input,
    messageId: "another",
    materials: [{ ...file, text: "password: sample-value" }],
  });
  assert(!sensitive.ok);
  assert.equal(f.agent.prompts.length, 1);
});
