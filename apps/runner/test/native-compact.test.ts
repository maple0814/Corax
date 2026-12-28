import { strict as assert } from "node:assert";
import test from "node:test";
import { fixture } from "./fixtures/native-compact.js";
import {
  isCoraxEvent,
  isCoraxCommandResultEnvelope,
  supports,
} from "@corax/protocol";

test("compact requires a verified live native turn; no cold resume, selection, handoff or planning", async (t) => {
  const { agent, requests, r, sessionId, seed, request, restart } =
    await fixture(t);
  const profile = (await r.send({ type: "agent.profile" })).profile;
  assert.equal(supports(profile, "compact"), process.platform === "darwin");
  const refused = async () =>
    assert.equal((await r.send(request)).error?.code, "capability_unavailable");
  await refused();
  await seed("/plan inspect");
  await refused();
  await seed();
  for (const patch of [
    { messageId: undefined },
    { text: "/compact x" },
    { selection: { id: "fixture" } },
    { executor: "fixture" },
    { main: "codex", handoff: "a".repeat(64) },
    { main: "remote:11111111-1111-1111-1111-111111111111:other" },
  ]) {
    assert.equal(
      (await r.send({ ...request, ...patch })).error?.code,
      "capability_unavailable",
    );
  }
  agent.identity.version = "unknown";
  assert.equal((await r.send(request)).error?.code, "binding_changed");
  agent.identity.version = "0.177.4";
  const cold = restart();
  assert.equal(
    (await cold.send(request)).error?.code,
    "capability_unavailable",
  );
  assert.equal(
    (await cold.send({ type: "session.status", sessionId })).compactReady,
    undefined,
  );
  assert.deepEqual(requests, []);
  assert.deepEqual(agent.resumes, []);
  assert.equal(agent.turnStarts, 2);
});

if (process.platform === "darwin") {
  for (const early of [true, false])
    test(`compact before ACK=${early}: exactly one receipt, preserve diagram and transfer, recover by message id`, async (t) => {
      const {
        r,
        threadId,
        sessionId,
        seed,
        agent,
        request,
        events,
        start,
        item,
        accepted,
        requests,
        basis,
        transfer,
        restart,
        usage,
      } = await fixture(t);
      const previous = await seed();
      const original = basis(),
        handoff = transfer();
      assert.equal(original?.tests?.[0].path, "seed.test.js");
      const status = await r.send({ type: "session.status", sessionId });
      assert.equal(status.compactReady, true);
      const envelope = {
        version: 1,
        kind: "result",
        requestId: "status",
        ...status,
      };
      assert(isCoraxCommandResultEnvelope(envelope));
      for (const patch of [
        { status: "running" },
        { nativeSelection: undefined },
        { compactReady: false },
      ])
        assert(!isCoraxCommandResultEnvelope({ ...envelope, ...patch }));
      const emit = () => {
        start("other", "foreign");
        start(previous);
        r.notify("turn/started", {
          threadId,
          turn: { id: "old", rootTurnId: previous, status: "inProgress" },
        });
        start();
        r.notify("turn/completed", {
          threadId,
          turn: { id: "ct", rootTurnId: previous, status: "failed" },
        });
        item(false, "other", previous);
        item();
        usage(25);
        item(true);
        item(true);
        if (!early) usage(40);
        r.finish(threadId, "ct");
      };
      agent.startCompact = async (id) => {
        requests.push(id);
        if (early) {
          emit();
          assert.deepEqual(accepted, []);
        } else setImmediate(emit);
      };
      assert.equal((await r.send(request)).turnId, "ct");
      assert.deepEqual(accepted, [threadId + ":ct"]);
      const stored = events();
      assert(stored.every(isCoraxEvent));
      const scope = stored.filter((e) => e.turnId === "ct");
      assert(!scope.some((e) => e.itemId || e.type.startsWith("item.")));
      assert.deepEqual(
        scope
          .filter((e) => e.type === "agent.observed")
          .map((e) => e.payload.kind),
        early ? ["usage", "compacted"] : ["usage", "compacted", "usage"],
      );
      assert.deepEqual(
        scope
          .filter((e) => e.type.startsWith("turn."))
          .map((e) => [e.type, e.payload.nativeMode]),
        [
          ["turn.started", "compact"],
          ["turn.completed", "compact"],
        ],
      );
      assert(
        !stored.some((e) => /^(run|plan|diagram|approval)\./.test(e.type)),
      );
      const rejected = await r.send({
        type: "diagram.generate",
        sessionId,
        basis: "ct",
        nativeRange: {
          start: scope.find((e) => e.type === "turn.started")!.seq,
          end: scope.find((e) => e.type === "turn.completed")!.seq,
        },
        files: [],
      });
      assert.equal(rejected.error?.code, "evidence_stale");
      assert.deepEqual(events(), stored);
      assert.deepEqual(basis(), original);
      assert.deepEqual(transfer(), handoff);
      assert.equal(
        (await r.send({ ...request, messageId: "repeat" })).error?.code,
        "capability_unavailable",
      );
      const cold = restart();
      assert.equal((await cold.send(request)).turnId, "ct");
      assert.deepEqual(cold.store.listEvents(sessionId, 0).events, stored);
      assert.deepEqual(agent.resumes, []);
      assert.deepEqual(requests, [threadId]);
      const follow = await cold.send({
        ...request,
        messageId: "after",
        text: "which color?",
      });
      assert(follow.turnId);
      assert.deepEqual(agent.resumes, [[threadId, "ct"]]);
      assert(!agent.prompts.at(-1)?.includes("/compact"));
      cold.finish(threadId, follow.turnId);
    });
}
