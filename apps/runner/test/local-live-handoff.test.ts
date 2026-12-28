import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { isContextAudit, remoteRef } from "@corax/protocol";
import { Providers } from "../src/providers/service.js";
import { setup } from "./fixtures/continuity.js";
import { answer } from "./fixtures/cold-handoff.js";

test("a local return after rejection still needs the excerpt, after acceptance it needs fresh consent but no duplicate history", async (t) => {
  let key: string | undefined;
  let calls = 0;
  const f = setup(
    (path) =>
      new Providers(
        path,
        () => ({
          getPassword: () => key ?? null,
          setPassword: (v) => {
            key = v;
          },
          deletePassword: () => false,
        }),
        async (url) => {
          if (String(url).endsWith("/models"))
            return Response.json({ data: [{ id: "reader" }] });
          calls++;
          return answer();
        },
      ),
  );
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const probes = (["list", "read", "resume"] as const).map((k) =>
    t.mock.method(f.agent.history, k, () => {
      throw Error("native_history_forbidden");
    }),
  );
  const { providers } = await r.send({
    type: "provider.manage",
    action: "save",
    name: "Reader",
    baseUrl: "https://fixture.invalid/v1",
    key: randomUUID(),
  });
  assert(providers);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const local = { sessionId, historySource: "corax" } as const;
  const message = (text: string) => ({
    ...local,
    type: "turn.send" as const,
    main: "codex",
    messageId: randomUUID(),
    text,
  });
  const api = await r.send({
    ...message("opening ORCHID"),
    main: remoteRef(providers.providers[0].id, "reader"),
  });
  assert(api.turnId);
  for (
    let i = 0;
    i < 30 && r.store.findSession(f.workspace, sessionId)?.status !== "idle";
    i++
  )
    await new Promise((resolve) => setImmediate(resolve));
  const preview = async () => {
    const res = await r.send({
      ...local,
      type: "agent.handoff",
      target: "codex",
    });
    assert(res.handoff, res.error?.code);
    return res.handoff;
  };
  const first = await preview();
  assert.match(first.summary, /ORCHID/);
  f.agent.failStartTurn = "rpc_reject";
  const rejected = await r.send({
    ...message("rejected LILAC"),
    handoff: first.digest,
  });
  assert.equal(rejected.error?.code, "turn_rejected");
  f.agent.failStartTurn = undefined;
  const retry = await preview();
  assert.match(retry.summary, /ORCHID/);
  assert.doesNotMatch(retry.summary, /LILAC/);
  const accepted = await r.send({
    ...message("accepted POPPY"),
    handoff: retry.digest,
  });
  assert(accepted.turnId);
  const carrier = r.store.bindings.latest(sessionId)!.nativeId;
  r.finish(carrier, accepted.turnId, "failed");
  const live = await preview();
  assert.equal(live.summary, "");
  assert.equal(live.throughSeq, 0);
  const next = message("continue IRIS");
  assert.equal((await r.send(next)).error?.code, "handoff_required");
  assert.equal(
    (await r.send({ ...next, handoff: retry.digest })).error?.code,
    "binding_changed",
  );
  const command = { ...next, handoff: live.digest };
  const ok = await r.send(command);
  assert(ok.turnId, ok.error?.code);
  assert.equal(f.agent.prompts.at(-1), next.text);
  assert.equal((await r.send(command)).turnId, ok.turnId);
  assert.equal(f.agent.turnStarts, 3);
  assert.equal(f.agent.threadStarts, 1);
  r.finish(carrier, ok.turnId);
  const context = r.store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.type === "turn.starting")
    .at(-1)?.payload.context;
  assert(isContextAudit(context));
  assert.equal(context.historyThroughSeq, 0);
  assert.equal(context.fragments.find((x) => x.source === "history")?.bytes, 0);
  const beforeClose = await preview();
  assert.equal(beforeClose.summary, "");
  assert.notEqual(beforeClose.digest, live.digest);
  r.close();
  r = f.launch();
  const cold = await preview();
  assert.match(cold.summary, /ORCHID[\s\S]*POPPY[\s\S]*IRIS/);
  assert.doesNotMatch(cold.summary, /LILAC/);
  const last = message("cold continuation");
  assert.equal(
    (await r.send({ ...last, handoff: beforeClose.digest })).error?.code,
    "binding_changed",
  );
  assert.equal(f.agent.threadStarts, 1);
  const reopened = await r.send({ ...last, handoff: cold.digest });
  assert(reopened.turnId && reopened.threadId === threadId);
  assert.equal(f.agent.prompts.at(-1)!.split("ORCHID").length, 2);
  assert.equal(f.agent.threadStarts, 2);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, reopened.turnId);
  assert.equal((await preview()).summary, "");
  assert.equal(calls, 1);
  for (const spy of probes) assert.equal(spy.mock.callCount(), 0);
});
