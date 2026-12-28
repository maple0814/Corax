import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeCoraxRequestEnvelope,
  isCoraxCommandResultEnvelope,
} from "../src/index.js";

test("checking one conversation never accepts an unscoped or blind import", () => {
  const decode = (command: object) =>
    decodeCoraxRequestEnvelope({ version: 1, requestId: "sync", command });
  const group = { instanceId: "codex:test", sessionId: "group-1" };
  const list = { type: "history.native", ...group };
  const preview = { nativeId: "one", title: "same", updatedAt: 3 };
  const apply = { type: "history.import", ...group, nativeId: "one", preview };
  for (const command of [list, apply]) {
    assert(decode(command));
    for (const change of [
      { sessionId: "" },
      { sessionId: "a".repeat(129) },
      { instanceId: undefined },
      { extra: 1 },
    ])
      assert.equal(decode({ ...command, ...change }), undefined);
  }
  assert.equal(
    decode({ type: list.type, sessionId: group.sessionId }),
    undefined,
  );
  assert.equal(
    decode({ ...group, type: apply.type, nativeId: "one" }),
    undefined,
  );
  assert.equal(decode({ ...apply, nativeId: "other" }), undefined);
});

test("an import carrying preview metadata must bind one scoped instance and the exact native ID", () => {
  const preview = { nativeId: "id", title: "", updatedAt: 0 };
  const command = {
    type: "history.import",
    instanceId: "codex:test",
    nativeId: "id",
    preview,
  };
  const decode = (change: object) =>
    decodeCoraxRequestEnvelope({
      version: 1,
      requestId: "selected",
      command: { ...command, ...change },
    });
  assert(decode({}));
  for (const change of [
    { instanceId: undefined },
    { type: "history.native" },
    { extra: true },
    { preview: null },
    { preview: { ...preview, nativeId: "other" } },
    { preview: { ...preview, title: "x".repeat(161) } },
    { preview: { ...preview, updatedAt: -1 } },
    { preview: { ...preview, updatedAt: 0.5 } },
    { preview: { ...preview, text: "unrequested" } },
  ])
    assert.equal(decode(change), undefined);
});

test("native preview v1 accepts old pages and scoped requests; cutoff metadata cannot stand alone", () => {
  const envelope = { version: 1, requestId: "preview" };
  const row = { nativeId: "id", title: "a", updatedAt: 1 };
  const result = {
    ...envelope,
    kind: "result",
    ok: true,
    nativeHistory: [row],
  };
  assert(isCoraxCommandResultEnvelope(result));
  for (const nativeHistoryTruncated of [true, false])
    assert(
      isCoraxCommandResultEnvelope({
        ...result,
        nativeHistory: [],
        nativeHistoryTruncated,
      }),
    );
  for (const change of [
    { ok: false },
    { nativeHistory: undefined },
    { nativeHistoryTruncated: "false" },
    { nativeHistory: [row, row] },
    { nativeHistory: [{ ...row, updatedAt: Number.MAX_SAFE_INTEGER }] },
  ])
    assert(
      !isCoraxCommandResultEnvelope({
        ...result,
        nativeHistoryTruncated: true,
        ...change,
      }),
    );
  for (const command of [
    { type: "history.native" },
    { type: "history.import", nativeId: "id" },
  ]) {
    assert(decodeCoraxRequestEnvelope({ ...envelope, command }));
    assert(
      decodeCoraxRequestEnvelope({
        ...envelope,
        command: { ...command, instanceId: "codex:test" },
      }),
    );
    for (const fields of [
      { instanceId: null },
      { instanceId: "" },
      { instanceId: "codex:test", cwd: "outside" },
      { unsafe: true },
    ])
      assert.equal(
        decodeCoraxRequestEnvelope({
          ...envelope,
          command: { ...command, ...fields },
        }),
        undefined,
      );
  }
});
