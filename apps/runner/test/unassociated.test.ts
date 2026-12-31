import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { CoraxCommand, CoraxCommandResult } from "@corax/protocol";
import { unassociatedHistory } from "../src/config/unassociated.js";
import { reconcileDesktop } from "../src/isolation/reconcile.js";
import {
  FakeCodex,
  sendCommand,
  startPortFixture,
} from "./fixtures/runner-server.js";

test("unassociated chat keeps local history and confirmed memory across shutdown, separate from A and B", async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "corax-chat-")));
  const active = new Set<() => Promise<void>>();
  t.after(async () => {
    for (const close of active) await close();
    rmSync(base, { recursive: true, force: true });
  });
  const root = join(base, ".corax");
  const cwd = join(root, "instances", "unassociated-workspace");
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, "AGENTS.md"), "UNWANTED_RULE");
  const history = join(root, "data", "unassociated", "history.sqlite");
  assert.equal(unassociatedHistory(root, cwd), history);
  assert.throws(() => unassociatedHistory(root, root));
  let threadCount = 0;
  async function open(path: string) {
    const codex = new FakeCodex();
    codex.identity.cwd = path;
    codex.threadStarts = threadCount;
    codex.turnStarts = threadCount;
    const f = await startPortFixture(
      root,
      path,
      `dev-${randomUUID()}`,
      codex,
      undefined,
      undefined,
      path === cwd ? "unassociated" : "workspace",
    );
    const send = (command: CoraxCommand) =>
      sendCommand(f, randomUUID(), command) as Promise<CoraxCommandResult>;
    const close = async () => {
      active.delete(close);
      threadCount = codex.threadStarts;
      f.socket.close();
      await f.stopRunner();
      assert(!existsSync(f.instanceDir));
      assert.equal(codex.stopCalls, 1);
    };
    active.add(close);
    return { send, close, codex };
  }
  const first = await open(cwd);
  const { sessionId } = await first.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId);
  for (const scope of ["project", "global"] as const) {
    assert.equal(
      (
        await first.send({
          type: "memory.propose",
          native: true,
          scope,
          key: "language",
          value: "JASPER",
          days: 1,
        })
      ).error?.code,
      "memory_refused",
    );
  }
  const proposed = await first.send({
    type: "memory.propose",
    native: true,
    scope: "workspace",
    key: "language",
    value: "JASPER",
    days: 1,
  });
  const id = proposed.memories?.[0]?.id;
  assert(id);
  assert((await first.send({ type: "memory.confirm", native: true, id })).ok);
  const turn = {
    type: "turn.send",
    sessionId,
    historySource: "corax",
    text: "marker ZEBRA",
    messageId: "initial",
  } as const;
  const sent = await first.send(turn);
  assert(sent.turnId, JSON.stringify(sent.error));
  assert.match(JSON.stringify(first.codex.turnInputs), /JASPER/);
  assert.doesNotMatch(
    JSON.stringify(first.codex.turnInputs),
    /UNWANTED_RULE|unassociated-workspace/,
  );
  assert((await first.send({ type: "turn.interrupt", sessionId })).ok);
  first.codex.emitNotification("turn/completed", {
    threadId: "thread-1",
    turn: { id: sent.turnId, status: "interrupted" },
  });
  assert.equal(
    (await first.send({ type: "workspace.status" })).error?.code,
    "capability_unavailable",
  );
  assert.equal(
    (await first.send({ type: "desk.action", request: { kind: "trees" } }))
      .error?.code,
    "desk_scope",
  );
  await first.close();
  assert(existsSync(history));
  assert(
    existsSync(join(root, "data", "unassociated", "memory", "memory.sqlite")),
  );
  assert.equal(reconcileDesktop(root), 0);
  for (const name of ["A", "B"]) {
    const path = join(base, name);
    mkdirSync(path);
    const project = await open(path);
    assert.deepEqual(
      (await project.send({ type: "session.list" })).sessions,
      [],
    );
    assert.deepEqual(
      (await project.send({ type: "memory.list", native: true })).memories,
      [],
    );
    assert.deepEqual(
      (await project.send({ type: "session.search", query: "ZEBRA" }))
        .messageSearch?.hits,
      [],
    );
    assert(
      (await project.send({ type: "session.create", historySource: "corax" }))
        .ok,
    );
    await project.close();
    assert(!existsSync(join(path, ".corax")));
  }
  const again = await open(cwd);
  assert.deepEqual(
    (await again.send({ type: "session.list" })).sessions?.map((s) => s.id),
    [sessionId],
  );
  assert.equal(
    (await again.send({ type: "memory.list", native: true })).memories?.[0].id,
    id,
  );
  assert.equal(
    (
      await again.send({
        type: "session.open",
        historySource: "corax",
        sessionId,
      })
    ).continuation,
    "local",
  );
  const continued = await again.send({
    ...turn,
    text: "continue",
    messageId: "next",
  });
  assert(continued.turnId, JSON.stringify(continued.error));
  assert.match(JSON.stringify(again.codex.turnInputs), /ZEBRA/);
  again.codex.emitNotification("turn/completed", {
    threadId: "thread-2",
    turn: { id: continued.turnId, status: "completed" },
  });
  await again.close();
});
