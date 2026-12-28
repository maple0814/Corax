import test from "node:test";
import assert from "node:assert/strict";
import {
  allowsHandoffTool,
  handoffTool,
  isCoraxCommand,
  isCoraxEvent,
  isCoraxCommandResultEnvelope,
  remoteRef,
} from "../src/index.js";
import { matchesResultTarget } from "../src/result-target.js";
const main = remoteRef("00000000-0000-4000-8000-000000000001", "reader");
const handoff = "a".repeat(64);
const sessionId = "group";
const throughSeq = 12;
test("v1 handoff: offers supplement old previews, cannot accompany a different result or an empty excerpt", () => {
  const preview = {
    digest: "b".repeat(64),
    summary: "constraint",
    target: main,
    throughSeq,
    truncated: false,
  };
  const result = {
    version: 1,
    kind: "result",
    requestId: "p",
    ok: true,
    sessionId,
    handoff: preview,
  };
  assert(isCoraxCommandResultEnvelope(result));
  const offer = { ...result, handoffToolDigest: handoff };
  assert(isCoraxCommandResultEnvelope(offer));
  const target = { type: "agent.handoff", sessionId } as const;
  assert(matchesResultTarget(target, offer));
  assert(!matchesResultTarget({ ...target, sessionId: "other" }, offer));
  assert(!matchesResultTarget({ ...target, type: "session.status" }, offer));
  assert(!matchesResultTarget(target, { ...offer, turnId: "other" }));
  for (const patch of [
    { handoffToolDigest: preview.digest },
    { handoffToolDigest: true },
    { handoff: undefined },
    { handoff: { ...preview, target: "codex" } },
    { handoff: { ...preview, throughSeq: 0 } },
    { handoff: { ...preview, summary: "" } },
    { ok: false },
  ])
    assert(!isCoraxCommandResultEnvelope({ ...offer, ...patch }));
});

test("tool handoff excludes native modes, delegation, unverified versions and model overrides", () => {
  const request = {
    type: "turn.send",
    sessionId,
    main,
    handoff,
    text: "continue",
  };
  assert(isCoraxCommand(request));
  const tool = { ...request, handoffTool };
  assert(isCoraxCommand(tool));
  for (const patch of [
    { main: "codex" },
    { handoff: undefined },
    { handoffTool: "v2" },
    { executor: main },
    { selection: { id: "model" } },
    { args: {} },
    ...[
      "/plan task",
      "/compact",
      "/skill test",
      "/corax delegate inspect",
      "@codex inspect",
      "@bad inspect",
    ].map((text) => ({ text })),
  ])
    assert(!isCoraxCommand({ ...tool, ...patch }));
  assert(!allowsHandoffTool("分别检查 A", { mode: "suggest" }));
});

test("tool turns and their receipts require a scoped stream, an API identity and no arbitrary payload", () => {
  const start = {
    version: 1,
    seq: 13,
    eventId: "e",
    type: "turn.started",
    sessionId,
    threadId: "t",
    turnId: "turn",
    occurredAt: "2026-12-25T00:00:00Z",
    payload: { source: "api", main, handoff, handoffTool, throughSeq },
  };
  assert(isCoraxEvent(start));
  for (const patch of [
    { source: "native" },
    { nativeThread: "n" },
    { handoffTool: true },
    { main: "codex" },
    { throughSeq: 0 },
    { handoff: "wrong" },
  ])
    assert(
      !isCoraxEvent({ ...start, payload: { ...start.payload, ...patch } }),
    );
  const item = {
    ...start,
    type: "item.completed",
    itemId: "i",
    seq: 14,
    payload: { method: "corax.read_handoff.v1", handoff },
  };
  assert(isCoraxEvent(item));
  const first = { model: "reader", usage: { input: 0, output: 1, total: 1 } };
  const valid = (firstResponse: unknown) =>
    isCoraxEvent({ ...item, payload: { ...item.payload, firstResponse } });
  assert(valid(first));
  assert(valid({ ...first, usage: null }));
  for (const bad of [
    undefined,
    null,
    { ...first, model: null },
    { ...first, model: "" },
    { ...first, usage: { ...first.usage, total: 2 } },
    { ...first, text: "private" },
    { ...first, usage: { ...first.usage, extra: true } },
  ])
    assert(!valid(bad));
  for (const patch of [
    { itemId: undefined },
    { threadId: undefined },
    { turnId: undefined },
    { type: "item.started" },
    { payload: { ...item.payload, summary: "text" } },
    { payload: { ...item.payload, handoff: "wrong" } },
  ])
    assert(!isCoraxEvent({ ...item, ...patch }));
});
