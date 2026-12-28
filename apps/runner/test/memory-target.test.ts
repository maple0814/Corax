import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxCommand } from "@corax/protocol";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
import { setup } from "./fixtures/continuity.js";

test("the native memory target is exclusive and is not a turn option", () => {
  const list = { type: "memory.list", native: true };
  assert.ok(isCoraxCommand(list));
  for (const fields of [
    { executor: "b" },
    { native: false },
    { native: 1 },
    { extra: true },
  ])
    assert.equal(isCoraxCommand({ ...list, ...fields }), false);
  assert.equal(
    isCoraxCommand({
      type: "turn.send",
      sessionId: "s",
      text: "hello",
      native: true,
    }),
    false,
  );
});

test("native A and the saved Exec B keep separate records and only matching turns use confirmed values", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  f.agent.models = ["a", "b"].map((id) => ({
    id,
    name: id,
    isDefault: id === "b",
    efforts: [],
  }));
  const port: CodexAppServerPort = f.agent;
  let bound: string | undefined = "a";
  port.threadModel = () => bound;
  const r = f.launch();
  t.after(() => r.close());
  assert(
    (
      await r.send({
        type: "provider.manage",
        action: "roles",
        plan: "",
        exec: "b",
      })
    ).ok,
  );
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const current = { sessionId, native: true as const };
  const proposal = {
    type: "memory.propose",
    scope: "execution",
    key: "style",
    days: 1,
  } as const;
  const old = await r.send({ ...proposal, sessionId, value: "candidate-pref" });
  const b = old.memories?.[0]?.id;
  assert(b);
  assert(
    (await r.send({ type: "memory.confirm", executor: "b", sessionId, id: b }))
      .ok,
  );
  assert.deepEqual(
    (await r.send({ type: "memory.list", sessionId })).memories?.map(
      (x) => x.id,
    ),
    [b],
  );
  assert.deepEqual(
    (await r.send({ type: "memory.list", ...current })).memories,
    [],
  );
  assert(!(await r.send({ type: "memory.revoke", ...current, id: b })).ok);
  const added = await r.send({ ...proposal, ...current, value: "native-pref" });
  const a = added.memories?.[0]?.id;
  assert(a && a !== b);
  assert(
    !(await r.send({ type: "memory.confirm", executor: "b", sessionId, id: a }))
      .ok,
  );
  const chat = async (preference?: string, selection?: { id: string }) => {
    const sent = await r.send({
      type: "turn.send",
      sessionId,
      text: "hello",
      ...(selection && { selection }),
    });
    assert(sent.turnId, sent.error?.code);
    const prompt = f.agent.prompts.at(-1)!;
    for (const p of ["native-pref", "candidate-pref"])
      assert.equal(prompt.includes(p), p === preference);
    r.finish(threadId, sent.turnId);
  };
  await chat();
  assert((await r.send({ type: "memory.confirm", ...current, id: a })).ok);
  f.agent.providerInstanceId = "codex:changed";
  assert.deepEqual(
    (await r.send({ type: "memory.list", ...current })).memories,
    [],
  );
  assert(!(await r.send({ type: "memory.revoke", ...current, id: a })).ok);
  f.agent.providerInstanceId = "codex:test";
  await chat("native-pref");
  await chat("candidate-pref", { id: "b" });
  bound = "b";
  assert.deepEqual(
    (await r.send({ type: "memory.list", ...current })).memories?.map(
      (x) => x.id,
    ),
    [b],
  );
  assert(!(await r.send({ type: "memory.revoke", ...current, id: a })).ok);
  assert(
    (await r.send({ type: "memory.revoke", sessionId, executor: "a", id: a }))
      .ok,
  );
  bound = "a";
  await chat();
  bound = undefined;
  for (const scope of [current, { native: true as const }]) {
    assert.deepEqual(
      (await r.send({ type: "memory.list", ...scope })).memories,
      [],
    );
    assert.equal(
      (await r.send({ ...proposal, ...scope, value: "unknown" })).error?.code,
      "memory_refused",
    );
  }
  assert(
    (
      await r.send({
        ...proposal,
        ...current,
        scope: "project",
        value: "project-pref",
      })
    ).ok,
  );
  assert.equal(f.agent.prompts.length, 4);
});
