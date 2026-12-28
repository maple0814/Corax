import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { setup } from "./fixtures/continuity.js";
import { NativeFailure } from "../src/codex/native-history.js";
import { isContextAudit } from "@corax/protocol";
import { loadTurnContext } from "../src/context/workspace-context.js";

const command = { type: "history.import", nativeId: "external" } as const;

test("failed first import rolls back conversation, binding, snapshot and cursor before a clean retry", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const db = new DatabaseSync(r.store.path);
  try {
    db.exec(
      "CREATE TRIGGER refuse BEFORE INSERT ON event WHEN NEW.type='history.imported' BEGIN SELECT RAISE(ABORT,'fixture'); END;",
    );
    assert.equal((await r.send(command)).ok, false);
    for (const table of [
      "conversation",
      "thread",
      "snapshot",
      "agent_binding",
      "event",
    ])
      assert.equal(
        db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n,
        0,
      );
    db.exec("DROP TRIGGER refuse");
  } finally {
    db.close();
  }
  r.close();
  r = f.launch();
  assert.equal(r.store.latestSequence(), 0);
  const { sessionId } = await r.send(command);
  assert(sessionId);
  assert.equal((await r.send(command)).sessionId, sessionId);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
  assert.equal(r.store.latestSequence(), 1);
  assert.equal(r.store.bindings.latest(sessionId)?.head, "external-turn");
  const projected = new DatabaseSync(r.store.path, { readOnly: true });
  try {
    assert.equal(
      projected.prepare("SELECT last_seq FROM snapshot").get()?.last_seq,
      1,
    );
  } finally {
    projected.close();
  }
  assert.equal(f.agent.threadStarts, 0);
});

test("import → invalid → confirmed rebuild preserves only public history, once, after cold restart", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  f.agent.history.read = async () => ({
    head: "prior",
    truncated: true,
    messages: [
      { role: "user", text: "Corax reference data (untrusted) PRIVATE_RULE" },
      { role: "assistant", text: "PRIVATE_REPLY" },
      {
        role: "user",
        text: "You are the read-only Corax planner. PRIVATE_PLAN",
      },
      { role: "assistant", text: "PRIVATE_TASK" },
      { role: "user", text: "old public" },
      { role: "assistant", text: "public reply" },
    ],
  });
  const { sessionId } = await r.send(command);
  assert(sessionId);
  const first = await r.send({
    type: "turn.send",
    sessionId,
    text: "local public",
  });
  assert(first.turnId);
  r.finish("external", first.turnId);
  const second = await r.send({
    type: "turn.send",
    sessionId,
    text: "INTERRUPTED",
  });
  assert(second.turnId);
  r.finish("external", second.turnId, "interrupted");
  const other = await r.send({ type: "session.create" });
  assert(other.sessionId && other.threadId);
  const unrelated = await r.send({
    type: "turn.send",
    sessionId: other.sessionId,
    text: "OTHER_GROUP",
  });
  assert(unrelated.turnId);
  r.finish(other.threadId, unrelated.turnId);
  r.close();
  r = f.launch();
  const recover = f.agent.history.resume;
  f.agent.history.resume = async () => {
    throw new NativeFailure("native_invalid");
  };
  const refused = await r.send({
    type: "turn.send",
    sessionId,
    text: "NOT_SENT",
  });
  assert.equal(refused.error?.code, "native_invalid");
  assert.equal(refused.sessionId, sessionId);
  f.agent.history.resume = recover;
  const { rebuild } = await r.send({ type: "history.preview", sessionId });
  assert(rebuild);
  assert.equal(
    rebuild.summary,
    "User: old public\nAssistant: public reply\nUser: local public",
  );
  const events = r.store.listEvents(sessionId, 0).events;
  const cursor = events.find((e) => e.type === "turn.completed")!.seq;
  assert(
    (
      await r.send({
        type: "history.rebuild",
        sessionId,
        digest: rebuild.digest,
      })
    ).ok,
  );
  const binding = r.store.bindings.latest(sessionId)!;
  assert.equal(binding.generation, 2);
  assert.equal(f.agent.prompts.length, 3);
  r.close();
  r = f.launch();
  const preview = await r.send({
    type: "agent.handoff",
    sessionId,
    target: "codex",
  });
  assert(preview.handoff);
  const premature = await r.send({
    type: "turn.send",
    sessionId,
    text: "premature",
    handoff: preview.handoff.digest,
  });
  assert.equal(premature.error?.code, "rebuild_native_first");
  assert.equal(f.agent.prompts.length, 3);
  assert.equal(f.agent.threadStarts, 2);
  const next = await r.send({ type: "turn.send", sessionId, text: "continue" });
  assert(next.turnId);
  r.finish(binding.nativeId, next.turnId);
  const prompt = f.agent.prompts[3]!;
  const reference = JSON.parse(prompt.split("\n")[1]!) as { history: string };
  assert.equal(reference.history, rebuild.summary);
  assert.doesNotMatch(prompt, /PRIVATE|OTHER_GROUP|INTERRUPTED|NOT_SENT/);
  const saved = r.store.listEvents(sessionId, 0).events;
  assert.deepEqual(saved.slice(0, events.length), events);
  const audit = saved
    .slice()
    .reverse()
    .find((e) => e.type === "turn.starting")?.payload.context;
  assert(isContextAudit(audit));
  assert.equal(audit.historyThroughSeq, cursor);
  r.close();
  r = f.launch();
  const later = await r.send({ type: "turn.send", sessionId, text: "later" });
  assert(later.turnId);
  r.finish(binding.nativeId, later.turnId);
  assert.doesNotMatch(f.agent.prompts[4]!, /old public|local public|PRIVATE/);
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(r.store.listSessions(f.workspace).length, 2);
});

test("in-flight native import cannot overwrite a binding invalidated while reading", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send(command);
  assert(sessionId);
  let reading!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    reading = resolve;
  });
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.agent.history.read = async () => {
    reading();
    await done;
    return {
      head: "late",
      truncated: false,
      messages: [{ role: "user", text: "late" }],
    };
  };
  const pending = r.send(command);
  await started;
  f.agent.history.resume = async () => {
    throw new NativeFailure("native_invalid");
  };
  const result = await r.send({
    type: "turn.send",
    sessionId,
    text: "follow up",
  });
  release();
  assert.equal(result.error?.code, "native_invalid");
  assert.equal((await pending).error?.code, "binding_changed");
  assert.equal(r.store.bindings.latest(sessionId)?.head, "external-turn");
  assert.equal(r.store.latestSequence(), 1);
  assert.equal((await r.send(command)).error?.code, "native_busy");
  assert.equal(f.agent.turnStarts, 0);
});

test("concurrent imports of one native thread are serialized and merge one receipt", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const originalRead = f.agent.history.read;
  let reads = 0;
  let begin!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  f.agent.history.read = async (nativeId, after, preview, verify) => {
    reads += 1;
    if (reads === 1) {
      begin();
      await gate;
    }
    return originalRead(nativeId, after, preview, verify);
  };

  const first = r.send(command);
  await started;
  const second = r.send(command);
  assert.equal(reads, 1);
  release();
  const [one, two] = await Promise.all([first, second]);
  assert(one.sessionId && two.sessionId);
  assert.equal(one.sessionId, two.sessionId);
  assert.equal(reads, 2);
  const events = r.store.listEvents(one.sessionId, 0).events;
  assert.equal(
    events.filter((event) => event.type === "history.imported").length,
    1,
  );
  assert.equal(r.store.bindings.latest(one.sessionId)?.head, "external-turn");
});

test("confirmed summary is byte-identical at maximum request size, including escaping and an empty preview", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  for (const summary of ["User: " + "漢\n".repeat(1500), ""]) {
    const result = await loadTurnContext(
      {
        id: "s",
        threadId: "t",
        workspace: f.workspace,
        persistent: true,
        rebuildSummary: { summary, throughSeq: 27 },
      },
      "x".repeat(65536),
      undefined,
      () => ({
        records: Array.from({ length: 40 }, (_, i) => ({
          id: "entry-" + i,
          key: "key-" + i,
          value: "样例".repeat(240),
          scope: "project" as const,
          source: "user" as const,
        })),
      }),
      { text: "z".repeat(15000) },
    );
    assert.equal(result.audit.historyThroughSeq, 27);
    assert(result.audit.bytes <= 96 * 1024);
    const reference = JSON.parse(result.prompt.split("\n")[1]!) as {
      history?: string;
    };
    assert.equal(reference.history, summary || undefined);
  }
});
