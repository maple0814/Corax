import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  contextBudget,
  isContextAudit,
  MAX_COMMAND_TEXT_BYTES,
} from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";
import {
  prefix,
  separator,
  standaloneRequest,
} from "../src/security/history-visibility.js";

const request = "x".repeat(MAX_COMMAND_TEXT_BYTES);
function outgoing(prompt: string) {
  assert(prompt.startsWith(prefix));
  const end = prompt.indexOf(separator, prefix.length);
  assert(end > prefix.length);
  return JSON.parse(prompt.slice(prefix.length, end)) as { memory?: string };
}

for (const mode of ["fragment", "escaped", "omitted"] as const) {
  test(`cross-session memory is complete per record, bounded and replayable: ${mode}`, async (t) => {
    const f = setup();
    let r = f.launch();
    t.after(() => {
      r.close();
      f.cleanup();
    });
    const source = (await r.send({ type: "session.create" })).sessionId!;
    const values = new Map<string, string>();
    const add = async (
      scope: "global" | "project" | "workspace",
      key: string,
      value: string,
    ) => {
      const result = await r.send({
        type: "memory.propose",
        sessionId: source,
        scope,
        key,
        value,
        days: 1,
      });
      const row = result.memories?.find(
        (x) => x.key === key && x.state === "candidate",
      );
      assert(row, result.error?.code);
      assert(
        (
          await r.send({
            type: "memory.confirm",
            sessionId: source,
            id: row.id,
          })
        ).ok,
      );
      values.set(key, value);
      return row.id;
    };
    await add("global", "tone", "global fallback");
    const active = await add(
      "workspace",
      "tone",
      "工作区「首选」" + "🌲".repeat(80),
    );
    for (let i = 0; i < 32; i++)
      await add(
        "project",
        `rule${i}`,
        `${i} 约束 ` + '规则"\\'.repeat(100) + " 必须保留结尾",
      );
    if (mode !== "fragment") {
      mkdirSync(join(f.workspace, "docs"));
      writeFileSync(join(f.workspace, "AGENTS.md"), "\t".repeat(12000));
      writeFileSync(
        join(f.workspace, "docs", "ENGINEERING_STANDARDS.md"),
        "\t".repeat(mode === "escaped" ? 2650 : 4230),
      );
    }
    const { sessionId, threadId } = await r.send({ type: "session.create" });
    assert(sessionId && threadId && source !== sessionId);
    const turn = await r.send({ type: "turn.send", sessionId, text: request });
    assert(turn.turnId, turn.error?.code);
    r.finish(threadId, turn.turnId);
    const prompt = f.agent.prompts.at(-1)!;
    assert.equal(standaloneRequest(prompt), request);
    const events = r.store.listEvents(sessionId, 0).events;
    const start = events.find((e) => e.type === "turn.starting")!.payload;
    assert(isContextAudit(start.context));
    const audit = start.context,
      fragment = audit.fragments.find((x) => x.source === "memory")!;
    assert.equal(audit.bytes, Buffer.byteLength(prompt));
    assert(audit.bytes <= contextBudget);
    assert.equal(start.memoryScopes, undefined);
    assert(fragment.truncated);
    const { memory } = outgoing(prompt);
    assert.equal(fragment.bytes, Buffer.byteLength(memory ?? ""));
    assert(fragment.bytes <= 12288);
    if (mode === "omitted") {
      assert.equal(fragment.state, "omitted");
      assert.equal(memory, undefined);
    } else {
      assert.equal(fragment.state, "included");
      assert(memory);
      assert(memory.endsWith("}]"), "partial record reached the native prompt");
      const rows = JSON.parse(memory) as { key: string; value: string }[];
      assert(rows.length >= 2 && rows.length < values.size);
      assert.equal(rows[0].key, "tone");
      for (const row of rows) assert.equal(row.value, values.get(row.key));
      assert.equal(new Set(rows.map((x) => x.key)).size, rows.length);
      assert(!memory.includes("global fallback"));
    }
    assert(!JSON.stringify(events).includes("必须保留结尾"));
    assert((await r.send({ type: "memory.revoke", id: active })).ok);
    r.close();
    r = f.launch();
    assert.deepEqual(r.store.listEvents(sessionId, 0).events, events);
    assert.equal(f.agent.prompts.length, 1);
    const third = await r.send({ type: "session.create" });
    assert(third.sessionId && third.threadId);
    const next = await r.send({
      type: "turn.send",
      sessionId: third.sessionId,
      text: "new request",
    });
    assert(next.turnId);
    r.finish(third.threadId, next.turnId);
    const after = outgoing(f.agent.prompts.at(-1)!);
    assert(after.memory && !after.memory.includes("首选"));
    assert(
      JSON.parse(after.memory).some((x: { key: string }) => x.key === "rule31"),
    );
    assert.deepEqual(r.store.listEvents(sessionId, 0).events, events);
  });
}

for (const change of ["revoke", "delete", "replace"] as const) {
  test(
    "memory " + change + " during project reads applies before dispatch",
    async (t) => {
      const f = setup();
      const r = f.launch();
      t.after(() => {
        r.close();
        f.cleanup();
      });
      const { sessionId, threadId } = await r.send({ type: "session.create" });
      assert(sessionId && threadId);
      const propose = async (value: string) => {
        const { memories } = await r.send({
          type: "memory.propose",
          scope: "project",
          key: "format",
          value,
          days: 1,
        });
        const row = memories?.find((x) => x.value === value);
        assert(row);
        return row.id;
      };
      const id = await propose("original preference");
      assert((await r.send({ type: "memory.confirm", id })).ok);
      const next =
        change === "replace"
          ? await propose("replacement preference")
          : undefined;
      writeFileSync(join(f.workspace, "AGENTS.md"), "project rules");
      const pending = r.send({
        type: "turn.send",
        sessionId,
        text: "new question",
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      const changed = await r.send(
        next
          ? { type: "memory.confirm", id: next }
          : {
              type: change === "delete" ? "memory.delete" : "memory.revoke",
              id,
            },
      );
      assert(changed.ok);
      assert.equal(f.agent.prompts.length, 0);
      const sent = await pending;
      assert(sent.turnId);
      r.finish(threadId, sent.turnId);
      const input = f.agent.prompts.at(-1)!;
      assert(
        !input.includes("original preference"),
        "old memory dispatched after change",
      );
      assert.equal(
        input.includes("replacement preference"),
        change === "replace",
      );
      const snapshot = r.store
        .listEvents(sessionId, 0)
        .events.find((e) => e.type === "turn.starting")!.payload;
      assert.deepEqual(snapshot.memoryScopes, next ? ["project"] : undefined);
    },
  );
}
