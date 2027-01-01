import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { isContextAudit, record, remoteRef } from "@corax/protocol";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import { liveRun } from "./fixtures/live-workflow.js";
import { answer } from "./fixtures/cold-handoff.js";

for (const fault of [
  "absent",
  "thread",
  "identity",
  "changed graph",
  "terminal",
] as const)
  test(`invalid live receipt (${fault}) refuses before reserving or issuing a turn`, async (t) => {
    const { store, receipt, send, message, codex, finish, prompts, local } =
      await liveRun(t);
    const request = message("check the outcome");
    const preview = () =>
      send({ ...local, type: "agent.handoff", target: "codex" });
    const offer = (await preview()).handoff;
    assert(offer && offer.summary.includes(String(receipt.payload.runId)));
    const confirmed = { ...request, main: "codex", handoff: offer.digest };
    const before = store.latestSequence();
    const db = new DatabaseSync(store.path);
    try {
      const events = store.listEvents(local.sessionId, 0).events;
      const end = events.at(-2)!;
      assert.equal(end.type, "run.fact");
      const original = fault === "terminal" ? end : receipt;
      const update = db.prepare(
        "UPDATE event SET type=?,thread_id=?,payload_json=? WHERE seq=?",
      );
      const corrupted = { ...original.payload };
      if (fault === "identity") corrupted.runId = randomUUID();
      if (fault === "terminal") corrupted.state = "cancelled";
      if (fault === "changed graph")
        corrupted.generatedAt = "2020-01-01T00:00:00.000Z";
      update.run(
        fault === "absent" ? "codex.notification" : original.type,
        fault === "thread" ? randomUUID() : original.threadId!,
        JSON.stringify(
          fault === "absent" ? { method: "missing_graph" } : corrupted,
        ),
        original.seq,
      );
      assert.equal(
        (await send(request)).error?.code,
        "event_replay_incomplete",
      );
      const code =
        fault === "thread"
          ? "session_scope_mismatch"
          : "event_replay_incomplete";
      assert.equal((await preview()).error?.code, code);
      assert.equal((await send(confirmed)).error?.code, code);
      assert.equal(store.latestSequence(), before);
      assert.equal(codex.turnStarts, 1);
      update.run(
        original.type,
        original.threadId!,
        JSON.stringify(original.payload),
        original.seq,
      );
    } finally {
      db.close();
    }
    const next = await send(confirmed);
    assert(next.turnId, JSON.stringify(next.error));
    assert(prompts.at(-1)!.includes(String(receipt.payload.runId)));
    assert.doesNotMatch(prompts.at(-1)!, /PRIVATE_/);
    await finish(next.turnId);
  });

test("definitive native rejection and duplicate lookup retain the receipt and recheck a later gap", async (t) => {
  const { store, receipt, send, message, codex, finish, prompts } =
    await liveRun(t);
  const rejected = message("rejected follow-up");
  codex.failStartTurn = "rpc_reject";
  assert.equal((await send(rejected)).error?.code, "turn_rejected");
  codex.failStartTurn = undefined;
  assert.equal((await send(rejected)).error?.code, "turn_rejected");
  assert.equal(codex.turnStarts, 2);
  assert.match(prompts.at(-1)!, /failed/);
  const { runId, revisionId, hash } = receipt.payload;
  const db = new DatabaseSync(store.path);
  try {
    db.prepare(
      "UPDATE event SET type='workflow.unavailable',payload_json=? WHERE seq=?",
    ).run(
      JSON.stringify({ runId, revisionId, hash, code: "graph_inconsistent" }),
      receipt.seq,
    );
  } finally {
    db.close();
  }
  const retry = await send(message("ask after rejection"));
  assert(retry.turnId);
  const prompt = prompts.at(-1)!;
  assert(prompt.includes(String(runId)));
  assert.match(prompt, /unavailable/);
  assert.doesNotMatch(prompt, /failed|PRIVATE_|rejected follow-up|evidence/);
  await finish(retry.turnId);
});

if (process.platform === "darwin")
  test("standalone compaction does not consume an independent execution receipt", async (t) => {
    const { threadId, receipt, send, message, codex, finish, prompts, wait } =
      await liveRun(t, true);
    Object.assign(codex, {
      startCompact: async () => {
        const turnId = "compact";
        codex.emitNotification("turn/started", {
          threadId,
          turn: { id: turnId, status: "inProgress" },
        });
        for (const method of ["item/started", "item/completed"])
          codex.emitNotification(method, {
            threadId,
            turnId,
            item: { type: "contextCompaction", id: "ci" },
          });
        codex.emitNotification("turn/completed", {
          threadId,
          turn: { id: turnId, status: "completed" },
        });
      },
    });
    const done = wait("turn.completed");
    const [compact] = await Promise.all([send(message("/compact")), done]);
    assert.equal(compact.turnId, "compact");
    assert.equal(codex.turnStarts, 2);
    const next = await send(message("after compression"));
    assert(next.turnId);
    assert(prompts.at(-1)!.includes(String(receipt.payload.runId)));
    await finish(next.turnId);
  });

test("a pending workflow crosses services only in the confirmed local summary and a fresh carrier", async (t) => {
  const requests: string[] = [];
  let key: string | undefined;
  const { receipt, send, message, codex, finish, prompts, wait, local } =
    await liveRun(
      t,
      false,
      (path) =>
        new LegacyApiProviders(
          path,
          () => ({
            getPassword: () => key ?? null,
            setPassword: (value) => {
              key = value;
            },
            deletePassword: () => false,
          }),
          async (url, init) => {
            if (String(url).endsWith("/models"))
              return Response.json({ data: [{ id: "reader" }] });
            requests.push(String(init?.body));
            return answer();
          },
        ),
    );
  const settings = await send({
    type: "provider.manage",
    action: "save",
    name: "Reader",
    baseUrl: "https://fixture.invalid/v1",
    key: randomUUID(),
  });
  assert(settings.providers);
  const main = remoteRef(settings.providers.providers[0].id, "reader");
  const question = { ...message("interpret the run"), main };
  assert.equal((await send(question)).error?.code, "handoff_required");
  const preview = await send({ ...local, type: "agent.handoff", target: main });
  assert(preview.handoff);
  const runId = String(receipt.payload.runId);
  assert(preview.handoff.summary.includes(runId));
  assert.doesNotMatch(preview.handoff.summary, /PRIVATE_/);
  assert.equal(
    (await send({ ...question, handoff: "0".repeat(64) })).error?.code,
    "binding_changed",
  );
  assert.equal(requests.length, 0);
  const done = wait("turn.completed");
  const [accepted] = await Promise.all([
    send({ ...question, handoff: preview.handoff.digest }),
    done,
  ]);
  assert(accepted.ok);
  assert.equal(requests.length, 1);
  const body: unknown = JSON.parse(requests.at(-1)!);
  assert(
    record(body) && Array.isArray(body.messages) && body.messages.length === 1,
  );
  const outgoing: unknown = body.messages[0];
  assert(record(outgoing) && typeof outgoing.content === "string");
  const reference: unknown = JSON.parse(outgoing.content.split("\n")[1]);
  assert.deepEqual(reference, { history: preview.handoff.summary });
  const back = await send({ ...local, type: "agent.handoff", target: "codex" });
  assert(back.handoff);
  assert.equal(codex.threadStarts, 1);
  const next = await send({
    ...message("continue now"),
    main: "codex",
    handoff: back.handoff.digest,
  });
  assert(next.turnId, JSON.stringify(next.error));
  assert.equal(codex.threadStarts, 2);
  assert.equal(prompts.at(-1)!.split(runId).length, 2);
  assert(prompts.at(-1)!.includes(JSON.stringify(back.handoff.summary)));
  assert.match(prompts.at(-1)!, /answer B/);
  await finish(next.turnId);
});

for (const confirmed of [false, true])
  test(`reapproved revisions retain ordered pending runs and audit truncation (explicit handoff: ${confirmed})`, async (t) => {
    const {
      store,
      receipt,
      send,
      message,
      codex,
      finish,
      prompts,
      wait,
      local,
    } = await liveRun(t);
    const { sessionId } = local;
    const ids = [String(receipt.payload.runId)];
    let last = receipt.seq;
    for (let i = 1; i <= 8; i++) {
      const prior = store.latestPlan(sessionId)!.revision;
      const edit = await send({
        type: "plan.adjust",
        sessionId,
        stepId: "verify",
        revisionId: prior.revisionId,
        hash: prior.hash,
        dependsOn: [],
        executor: i % 2 ? "codex" : "checksum",
      });
      assert(edit.ok, JSON.stringify(edit.error));
      const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
      const scope = { sessionId, revisionId, hash };
      assert(
        (await send({ ...scope, type: "plan.review", decision: "approved" }))
          .ok,
      );
      const graph = wait("workflow.graph");
      const [started] = await Promise.all([
        send({ ...scope, type: "run.start" }),
        graph,
      ]);
      assert(started.ok);
      const saved = store.listEvents(sessionId, last).events.at(-1)!;
      assert.equal(saved.type, "workflow.graph");
      last = saved.seq;
      ids.push(String(saved.payload.runId));
    }
    assert.equal(codex.turnStarts, 1);
    const preview = () =>
      send({ sessionId, type: "agent.handoff", target: "codex" });
    const offer = confirmed ? (await preview()).handoff : undefined;
    if (confirmed) {
      assert(offer?.truncated);
      assert.equal(offer.throughSeq, last);
      assert.doesNotMatch(offer.summary, /User:|PRIVATE_|verify digest/);
      assert.equal(store.latestSequence(sessionId), last);
    }
    const next = await send({
      ...message("compare the runs"),
      ...(offer ? { main: "codex", handoff: offer.digest } : {}),
    });
    assert(next.turnId, JSON.stringify(next.error));
    const prompt = prompts.at(-1)!;
    assert(!prompt.includes(ids[0]));
    if (offer) assert(prompt.includes(JSON.stringify(offer.summary)));
    const retained = ids.slice(1);
    assert(
      retained.every(
        (id, i) =>
          prompt.includes(id) &&
          (!i || prompt.indexOf(id) > prompt.indexOf(retained[i - 1])),
      ),
    );
    assert.doesNotMatch(prompt, /PRIVATE_/);
    const audit = store
      .listEvents(sessionId, last)
      .events.find((e) => e.type === "turn.starting")?.payload.context;
    assert(isContextAudit(audit));
    assert.equal(audit.historyThroughSeq, last);
    assert.equal(
      audit.fragments.find((f) => f.source === "history")?.truncated,
      true,
    );
    await finish(next.turnId);
    if (confirmed) {
      assert.equal((await preview()).handoff?.summary, "");
      assert.equal(codex.threadStarts, 1);
      assert.equal(codex.turnStarts, 2);
    }
  });
