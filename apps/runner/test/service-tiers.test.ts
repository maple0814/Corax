import assert from "node:assert/strict";
import test from "node:test";
import {
  isModelCatalog,
  isModelSelection,
  selectableModel,
} from "@corax/protocol";
import { decodeModels } from "../src/codex/models.js";
import { setup } from "./fixtures/continuity.js";

const model = {
  model: "fixture",
  displayName: "Fixture",
  supportedReasoningEfforts: [],
};
const fast = { id: "priority", name: "Fast", description: "Fast responses" };
const legacy = { id: "fast", name: "Fast", description: "" };
const raw = {
  ...model,
  serviceTiers: [{ ...fast, internal: "private" }],
  additionalSpeedTiers: ["fast"],
  defaultServiceTier: "priority",
};

test("catalogue tiers use only public fields, prefer modern IDs, and fall back only for absent or empty catalogues", () => {
  const [current] = decodeModels([raw], true);
  assert.deepEqual(current.serviceTiers, [fast]);
  assert.equal(current.defaultServiceTier, fast.id);
  for (const serviceTiers of [undefined, []]) {
    const [old] = decodeModels([{ ...raw, serviceTiers }], true);
    assert.deepEqual(old.serviceTiers, [legacy]);
    assert.equal(old.defaultServiceTier, undefined);
  }
  for (const serviceTiers of [
    null,
    [{ ...fast, id: "default" }],
    [{ ...fast, name: "bad\nname" }],
    Array(17).fill(fast),
  ]) {
    assert.equal(
      decodeModels([{ ...raw, serviceTiers }], true)[0].serviceTiers,
      undefined,
    );
  }
  assert.equal(decodeModels([raw], false)[0].serviceTiers, undefined);
  assert(isModelCatalog([current]));
  assert(!isModelCatalog([{ ...current, defaultServiceTier: "unknown" }]));
  assert(!isModelCatalog([{ ...current, serviceTiers: [fast, fast] }]));
  for (const tier of ["priority", "default"])
    assert(selectableModel([current], { id: model.model, serviceTier: tier }));
  assert(!selectableModel([current], { id: model.model, serviceTier: "fast" }));
  assert(
    !selectableModel(decodeModels([model], true), {
      id: model.model,
      serviceTier: "default",
    }),
  );
  assert(!isModelSelection({ id: model.model, serviceTier: { id: "fast" } }));
});

test("local receipts distinguish speeds after restart and refuse an unadvertised tier before dispatch", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  f.agent.models = decodeModels([raw], true);
  const r = f.launch();
  const { sessionId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId);
  const cmd = {
    type: "turn.send",
    sessionId,
    messageId: "speed-1",
    historySource: "corax",
    text: "hello",
    selection: { id: model.model, serviceTier: "priority" },
  } as const;
  let turnId;
  try {
    assert.equal(
      (
        await r.send({
          ...cmd,
          selection: { ...cmd.selection, serviceTier: "fast" },
        })
      ).error?.code,
      "model_not_available",
    );
    assert.equal(f.agent.turnStarts, 0);
    const sent = await r.send(cmd);
    assert(sent.turnId, sent.error?.code);
    turnId = sent.turnId;
    r.finish(r.store.bindings.latest(cmd.sessionId)!.nativeId, turnId);
    const result = r.store
      .listEvents(cmd.sessionId, 0)
      .events.find((e) => e.type === "turn.started");
    assert.deepEqual(result?.payload.nativeSelection, cmd.selection);
  } finally {
    r.close();
  }
  const next = f.launch();
  t.after(next.close);
  assert.equal((await next.send(cmd)).turnId, turnId);
  assert.equal(
    (
      await next.send({
        ...cmd,
        selection: { ...cmd.selection, serviceTier: "default" },
      })
    ).error?.code,
    "request_id_conflict",
  );
  assert.equal(f.agent.turnStarts, 1);
});
