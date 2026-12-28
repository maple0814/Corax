import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxCommand, isCoraxCommandResultEnvelope } from "@corax/protocol";

test("only a specific native turn can be pinned to two ordered receipt positions", () => {
  const request = {
    type: "diagram.generate",
    sessionId: "group",
    basis: "turn-1",
    files: ["service.mjs"],
  };
  const nativeRange = { start: 4, end: 9 };
  assert(isCoraxCommand(request));
  assert(isCoraxCommand({ ...request, nativeRange }));
  for (const range of [
    null,
    {},
    { start: 0, end: 9 },
    { start: 9, end: 9 },
    { start: 9, end: 8 },
    { start: 4, end: 9.1 },
    { start: 1, end: 2 ** 53 },
    { ...nativeRange, thread: "another" },
  ])
    assert(!isCoraxCommand({ ...request, nativeRange: range }));
  for (const basis of ["latest", "turn 1", "", "a".repeat(129)])
    assert(!isCoraxCommand({ ...request, nativeRange, basis }));
  assert(!isCoraxCommand({ ...request, nativeRange, model: "model" }));
});

test("a matching snapshot reference is metadata on a successful scoped result only", () => {
  const diagramSnapshot = {
    id: "snapshot",
    basis: "turn-1",
    createdAt: "2026-12-26T00:00:00Z",
  };
  const ok = {
    kind: "result",
    version: 1,
    requestId: "request",
    ok: true,
    sessionId: "group",
    diagramSnapshot,
  };
  assert(isCoraxCommandResultEnvelope(ok));
  for (const fields of [
    { sessionId: undefined },
    { ok: false },
    { sourceLine: "text" },
    { diagramSnapshot: { ...diagramSnapshot, basis: "latest" } },
    { diagramSnapshot: { ...diagramSnapshot, createdAt: "invalid" } },
    { diagramSnapshot: { ...diagramSnapshot, body: "unexpected" } },
  ])
    assert(!isCoraxCommandResultEnvelope({ ...ok, ...fields }));
});
