import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { isContextAudit, remoteRef } from "@corax/protocol";
import {
  historyForHandoff,
  publicHistory,
} from "../src/context/public-history.js";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import { setup } from "./fixtures/continuity.js";
import { answer } from "./fixtures/cold-handoff.js";

const local = { historySource: "corax" } as const;
const models = ["a", "b"].map((id) => ({
  id,
  name: id,
  isDefault: id === "a",
  efforts: [],
}));

for (const [status, expected] of [
  ["completed", ""],
  ["failed", "\nCorax: [turn.failed]"],
  ["interrupted", "\nCorax: [turn.interrupted]"],
  ["restart", "\nCorax: [unfinished response]"],
] as const)
  test(`local ${status} before the first public reply: cold model and API handoff keep the recorded outcome`, async (t) => {
    let key: string | undefined;
    const requests: string[] = [];
    const f = setup(
      (path) =>
        new LegacyApiProviders(
          path,
          () => ({
            getPassword: () => key ?? null,
            setPassword: (v) => {
              key = v;
            },
            deletePassword: () => false,
          }),
          async (url, init) => {
            if (String(url).endsWith("/models"))
              return Response.json({ data: [{ id: "reader" }] });
            requests.push(
              JSON.parse(String(init?.body)).messages.at(-1).content,
            );
            return answer();
          },
        ),
    );
    const forbidden = (["list", "read", "resume"] as const).map((k) =>
      t.mock.method(f.agent.history, k, () => {
        throw Error("native_history_forbidden");
      }),
    );
    f.agent.models = models;
    let r = f.launch();
    t.after(() => r.close());
    t.after(f.cleanup);
    const { providers } = await r.send({
      type: "provider.manage",
      action: "save",
      name: "Reader",
      baseUrl: "https://fixture.invalid/v1",
      key: randomUUID(),
    });
    assert(providers);
    const target = remoteRef(providers.providers[0].id, "reader");
    const { sessionId, threadId } = await r.send({
      ...local,
      type: "session.create",
    });
    assert(sessionId && threadId);
    assert((await r.send({ type: "models.list" })).ok);
    const first = {
      ...local,
      type: "turn.send" as const,
      sessionId,
      text: "核对 ORCHID",
      messageId: "initial",
      selection: { id: "a" },
    };
    const a = await r.send(first);
    assert(a.turnId);
    if (status !== "restart")
      r.finish(r.store.bindings.latest(sessionId)!.nativeId, a.turnId, status);
    const through = r.store.latestSequence();
    r.close();
    r = f.launch();
    const saved = r.store.listEvents(sessionId, 0).events;
    assert(!saved.some((e) => e.type === "message.delta"));
    assert.equal(
      (await r.send({ ...local, sessionId, type: "session.open" })).threadId,
      threadId,
    );
    assert.equal((await r.send(first)).turnId, a.turnId);
    const preview = async (target: string) => {
      const { handoff } = await r.send({
        ...local,
        type: "agent.handoff",
        sessionId,
        target,
      });
      assert(handoff);
      return handoff;
    };
    const native = await preview("codex");
    assert.equal(native.summary, "User: 核对 ORCHID" + expected);
    assert.equal(native.throughSeq, through);
    assert.equal(native.truncated, false);
    const stale = await preview(target);
    assert.equal(stale.summary, native.summary);
    assert.equal(stale.truncated, false);
    assert.deepEqual(r.store.listEvents(sessionId, 0).events, saved);
    assert.equal(f.agent.turnStarts, 1);
    assert((await r.send({ type: "models.list" })).ok);
    const b = await r.send({
      ...first,
      text: "check the outcome",
      messageId: "next",
      selection: { id: "b" },
    });
    assert(b.turnId && b.threadId === threadId);
    assert.equal(
      JSON.parse(f.agent.prompts[1].split("\n")[1]).history,
      native.summary,
    );
    assert.deepEqual(
      f.agent.selections.map((s) => s?.id),
      ["a", "b"],
    );
    r.finish(r.store.bindings.latest(sessionId)!.nativeId, b.turnId);
    const audit = r.store
      .listEvents(sessionId, through)
      .events.find((e) => e.type === "turn.starting")?.payload.context;
    assert(isContextAudit(audit));
    assert.equal(audit.historyThroughSeq, through);
    assert.equal(
      audit.fragments.find((x) => x.source === "history")?.truncated,
      false,
    );
    assert.equal(
      audit.fragments.find((x) => x.source === "history")?.bytes,
      Buffer.byteLength(native.summary),
    );
    const api = {
      ...local,
      type: "turn.send" as const,
      sessionId,
      main: target,
      text: "continue",
      messageId: "to-api",
    };
    assert.equal(
      (await r.send({ ...api, handoff: stale.digest })).error?.code,
      "binding_changed",
    );
    assert.equal((await r.send(api)).error?.code, "handoff_required");
    assert.equal(requests.length, 0);
    const fresh = await preview(target);
    assert.equal(fresh.summary, native.summary + "\nUser: check the outcome");
    const confirmed = { ...api, handoff: fresh.digest };
    const sent = await r.send(confirmed);
    assert(sent.turnId && sent.threadId === threadId);
    for (
      let i = 0;
      i < 30 && r.store.findSession(f.workspace, sessionId)?.status !== "idle";
      i++
    )
      await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await r.send(confirmed)).turnId, sent.turnId);
    assert.equal(requests.length, 1);
    assert.equal(JSON.parse(requests[0].split("\n")[1]).history, fresh.summary);
    assert.equal(r.store.listSessions(f.workspace).length, 1);
    assert(forbidden.every((spy) => spy.mock.callCount() === 0));
  });

test("a long escaped question cannot displace its interruption status", async (t) => {
  const f = setup();
  const r = f.launch();
  t.after(r.close);
  t.after(f.cleanup);
  const { sessionId, threadId } = await r.send({
    ...local,
    type: "session.create",
  });
  assert(sessionId && threadId);
  const text = '约束🦉"\n'.repeat(950);
  const sent = await r.send({
    ...local,
    type: "turn.send",
    sessionId,
    messageId: "long",
    text,
  });
  assert(sent.turnId, sent.error?.code);
  r.finish(
    r.store.bindings.latest(sessionId)!.nativeId,
    sent.turnId,
    "interrupted",
  );
  const { content, truncated } = publicHistory(
    r.store,
    sessionId,
    threadId,
    "local",
  );
  assert(truncated);
  assert(content.startsWith("User: 约束🦉"));
  assert(content.endsWith("\nCorax: [turn.interrupted]"));
  assert.equal(Buffer.from(content).toString(), content);
  assert(
    Buffer.byteLength(content) <= 8000 &&
      Buffer.byteLength(JSON.stringify(content)) - 2 <= 8000,
  );
});

test("a redacted answer keeps only the contiguous complete-code-point prefix at the local handoff cut", async (t) => {
  const f = setup();
  let r = f.launch();
  t.after(() => r.close());
  t.after(f.cleanup);
  for (const offset of [8191, 8190]) {
    const { sessionId, threadId } = await r.send({
      ...local,
      type: "session.create",
    });
    assert(sessionId && threadId);
    const sent = await r.send({
      ...local,
      type: "turn.send",
      sessionId,
      text: "核对",
      messageId: "first",
    });
    assert(sent.turnId);
    const prefix = ("sample token=" + "x".repeat(600) + " ").padEnd(
      offset,
      "a",
    );
    const chunks = [
      prefix.slice(0, 4096),
      prefix.slice(4096),
      "🦉",
      "NOT_IN_PREFIX",
    ];
    for (const delta of chunks)
      r.store.appendEvent({
        version: 1,
        seq: r.store.latestSequence() + 1,
        eventId: randomUUID(),
        sessionId,
        threadId,
        turnId: sent.turnId,
        itemId: "answer",
        type: "message.delta",
        occurredAt: new Date().toISOString(),
        payload: { delta },
      });
    r.finish(r.store.bindings.latest(sessionId)!.nativeId, sent.turnId);
    r.close();
    r = f.launch();
    const history = publicHistory(r.store, sessionId, threadId, "local");
    assert(history.redacted && history.truncated);
    assert(history.content.includes("[REDACTED]"));
    assert.doesNotMatch(
      history.content,
      /NOT_IN_PREFIX|x{20}|[\uD800-\uDFFF]/u,
    );
    assert.equal(history.content.endsWith("🦉"), offset === 8190);
    assert.deepEqual(
      r.store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.type === "message.delta")
        .map((e) => e.payload.delta),
      chunks,
    );
    const next = await r.send({
      ...local,
      type: "turn.send",
      sessionId,
      text: "continue",
      messageId: "next",
    });
    assert(next.turnId);
    assert.equal(
      JSON.parse(f.agent.prompts.at(-1)!.split("\n")[1]).history,
      history.content,
    );
    r.finish(r.store.bindings.latest(sessionId)!.nativeId, next.turnId);
  }
});

for (const terminal of ["interrupted", "failed"] as const)
  test(`local history distinguishes a retained ${terminal} response from omitted content`, async (t) => {
    const f = setup();
    let r = f.launch();
    t.after(() => r.close());
    t.after(f.cleanup);
    const { sessionId, threadId } = await r.send({
      ...local,
      type: "session.create",
    });
    assert(sessionId && threadId);
    async function attempt(id: string, delta: string) {
      const sent = await r.send({
        ...local,
        type: "turn.send",
        sessionId: sessionId!,
        messageId: id,
        text: "keep " + id,
      });
      assert(sent.turnId);
      r.store.appendEvent({
        version: 1,
        seq: r.store.latestSequence() + 1,
        eventId: randomUUID(),
        sessionId: sessionId!,
        threadId,
        turnId: sent.turnId,
        itemId: "part",
        type: "message.delta",
        occurredAt: new Date().toISOString(),
        payload: { delta },
      });
      r.finish(
        r.store.bindings.latest(sessionId!)!.nativeId,
        sent.turnId,
        terminal,
      );
    }
    await attempt("one", "partial");
    r.close();
    r = f.launch();
    const projection = () =>
      publicHistory(r.store, sessionId, threadId, "local");
    const kept = projection();
    assert.equal(
      kept.content,
      "User: keep one\nAssistant: [turn." + terminal + "]\npartial",
    );
    assert.equal(kept.truncated, false);
    const live = historyForHandoff(
      r.store,
      sessionId,
      threadId,
      "live-local",
    ).history;
    assert.equal(live.content, "");
    assert.equal(live.truncated, false);
    const omitted = publicHistory(r.store, sessionId, threadId, "transfer");
    assert.equal(omitted.content, "");
    assert(omitted.truncated);
    const preview = await r.send({
      ...local,
      type: "agent.handoff",
      sessionId,
      target: "codex",
    });
    assert.equal(preview.handoff?.summary, kept.content);
    assert.equal(preview.handoff?.truncated, false);
    await attempt("two", "界".repeat(3000));
    const submitted = r.store
      .listEvents(sessionId, kept.throughSeq)
      .events.find((e) => e.type === "turn.starting")?.payload.context;
    assert(isContextAudit(submitted));
    const sentHistory = submitted.fragments.find((x) => x.source === "history");
    assert.equal(sentHistory?.bytes, Buffer.byteLength(kept.content));
    assert.equal(sentHistory?.truncated, false);
    assert.equal(
      JSON.parse(f.agent.prompts.at(-1)!.split("\n")[1]).history,
      kept.content,
    );
    assert(projection().truncated);
    await attempt("three", "newer");
    const shortened = projection();
    assert(shortened.truncated);
    assert(
      shortened.content.endsWith("\nAssistant: [turn." + terminal + "]\nnewer"),
    );
    assert(!shortened.content.includes("keep one"));
    assert(shortened.throughSeq > kept.throughSeq);
  });
