import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { remoteRef, type CoraxEvent } from "@corax/protocol";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import { NativeFailure } from "../src/codex/native-history.js";
import { CodexRpcError } from "../src/codex/rpc.js";
import { setup } from "./fixtures/continuity.js";
import { sameNameProjects } from "./fixtures/same-name-projects.js";
import { waitForMessage } from "./fixtures/runner-server.js";

async function transferred(t: TestContext) {
  const { a, b, launch } = sameNameProjects(t);
  const sent: string[] = [];
  let key: string | undefined;
  const open = () =>
    launch(
      a,
      b,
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
            sent.push(String(init?.body));
            return Response.json({
              choices: [
                { finish_reason: "stop", message: { content: "B completed" } },
              ],
            });
          },
        ),
    );
  const f = await open();
  const { providers } = await f.send({
    type: "provider.manage",
    action: "save",
    baseUrl: "https://fixture.invalid/v1",
    name: "Reader",
    key: randomUUID(),
  });
  assert(providers);
  const target = remoteRef(providers.providers[0].id, "reader");
  const { sessionId } = await f.send({ type: "session.create" });
  assert(sessionId);
  const { turnId } = await f.send({
    type: "turn.send",
    sessionId,
    text: a.marker,
    messageId: randomUUID(),
  });
  assert(turnId);
  f.agent.finish(turnId);
  const { handoff } = await f.send({
    type: "agent.handoff",
    sessionId,
    target,
  });
  assert(handoff);
  const done = waitForMessage(
    f.socket,
    (m) => (m.event as CoraxEvent)?.type === "turn.completed",
  );
  assert(
    (
      await f.send({
        type: "turn.send",
        sessionId,
        main: target,
        text: "request for B",
        messageId: randomUUID(),
        handoff: handoff.digest,
      })
    ).ok,
  );
  await done;
  assert.equal(sent.length, 1);
  const preview = {
    type: "agent.handoff",
    sessionId,
    target: "codex",
  } as const;
  const { handoff: back } = await f.send(preview);
  assert(back);
  const first = await f.send({
    type: "turn.send",
    sessionId,
    text: "first omitted",
    main: "codex",
    messageId: randomUUID(),
    handoff: back.digest,
  });
  assert(first.turnId);
  f.agent.finish(first.turnId, "failed");
  const { handoff: before } = await f.send(preview);
  assert(before?.truncated);
  assert.match(before.summary, /B completed/);
  return { f, open, sessionId, preview, before, sent };
}

for (const status of ["failed", "interrupted", "rejected"])
  test(
    "unchanged public history does not recycle handoff consent after " + status,
    async (t) => {
      const { f, open, sessionId, preview, before, sent } =
        await transferred(t);
      const send = {
        type: "turn.send",
        sessionId,
        main: "codex",
        messageId: randomUUID(),
        text: "second omitted",
        handoff: before.digest,
      } as const;
      if (status === "rejected")
        f.agent.startTurn = async () => {
          throw new CodexRpcError("turn/start", -1, "fixture rejection");
        };
      const second = await f.send(send);
      if (status === "rejected")
        assert.equal(second.error?.code, "turn_rejected");
      else {
        assert(second.turnId);
        f.agent.finish(second.turnId, status);
      }
      const r = await open();
      const duplicate = await r.send(send);
      assert.equal(duplicate.turnId, second.turnId);
      assert.equal(duplicate.error?.code, second.error?.code);
      assert.equal(r.agent.calls.length, 0);
      const { handoff: fresh } = await r.send(preview);
      assert(fresh);
      assert.equal(fresh.truncated, before.truncated);
      assert.equal(fresh.summary, before.summary);
      assert.equal(fresh.throughSeq, before.throughSeq);
      const attempt = {
        ...send,
        text: "continue now",
        messageId: randomUUID(),
      };
      const stale = await r.send(attempt);
      assert.equal(stale.error?.code, "binding_changed");
      assert.notEqual(fresh.digest, before.digest);
      assert.equal(r.agent.calls.length, 0);
      assert.equal(r.agent.turnStarts, 0);
      assert.equal(r.agent.threadStarts, 0);
      const ok = await r.send({ ...attempt, handoff: fresh.digest });
      assert(ok.turnId);
      r.agent.finish(ok.turnId);
      assert.equal(r.agent.turnStarts, 1);
      assert.equal(sent.length, 1);
      assert.match(r.agent.prompts[0], /B completed/);
      assert.doesNotMatch(r.agent.prompts[0], /omitted/);
      assert.deepEqual(r.agent.calls, [
        "thread/list",
        "thread/read",
        "thread/resume",
        "turn/start",
      ]);
    },
  );

test("a new binding invalidates a preview even if the public history is identical", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId,
    text: "original",
  });
  assert(turnId);
  r.finish(threadId, turnId);
  const query = { type: "agent.handoff", sessionId, target: "codex" } as const;
  const { handoff: before } = await r.send(query);
  assert(before);
  const other = await r.send({ type: "session.create" });
  assert(other.sessionId && other.threadId);
  const remote = await r.send({
    type: "turn.send",
    sessionId: other.sessionId,
    text: "unrelated",
  });
  assert(remote.turnId);
  r.finish(other.threadId, remote.turnId);
  assert.deepEqual((await r.send(query)).handoff, before);
  r.close();
  r = f.launch();
  f.agent.history.resume = async () => {
    throw new NativeFailure("native_invalid");
  };
  assert.equal(
    (await r.send({ type: "turn.send", sessionId, text: "test" })).error?.code,
    "native_invalid",
  );
  const { rebuild } = await r.send({ type: "history.preview", sessionId });
  assert(rebuild);
  assert(
    (
      await r.send({
        type: "history.rebuild",
        sessionId,
        digest: rebuild.digest,
      })
    ).ok,
  );
  const { handoff: after } = await r.send(query);
  assert(after);
  assert.equal(before.summary, after.summary);
  assert.equal(before.throughSeq, after.throughSeq);
  assert.equal(before.truncated, after.truncated);
  assert.notEqual(before.digest, after.digest);
  assert.equal(
    (
      await r.send({
        type: "turn.send",
        sessionId,
        text: "new",
        main: "codex",
        handoff: before.digest,
      })
    ).error?.code,
    "binding_changed",
  );
  assert.equal(f.agent.turnStarts, 2);
});
