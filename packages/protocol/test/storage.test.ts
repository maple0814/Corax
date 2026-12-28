import assert from "node:assert/strict";
import test from "node:test";
import {
  isCoraxCommand,
  isCoraxCommandResultEnvelope,
  matchesResultTarget,
} from "../src/index.js";

const base = { version: 1, kind: "result", ok: true, requestId: "read" };
const locations = ["history", "memory", "providers", "extensions"].map(
  (kind, i) => ({
    kind,
    path: [
      "/private/a.db",
      String.raw`C:\Users\memory.sqlite`,
      String.raw`\\server\share\providers.db`,
      "/extensions.db",
    ][i],
    available: true,
    bytes: 0,
  }),
);
const storage = {
  locations,
  runtimeCache: { entries: 1, bytes: 3, clearable: true },
};
const storageClear = { scope: "runtime_cache", entries: 1, bytes: 3 };

test("storage commands accept only an explicit runtime cache scope and no paths", () => {
  assert(isCoraxCommand({ type: "storage.info" }));
  const clear = { type: "storage.clear", scope: "runtime_cache" };
  assert(isCoraxCommand(clear));
  for (const value of [
    { ...clear, scope: "all" },
    { type: clear.type },
    { ...clear, path: "/tmp" },
    { type: "storage.info", workspace: "/" },
  ])
    assert(!isCoraxCommand(value));
});

test("storage responses bind to one request and reject malformed paths, counts and unrelated data", () => {
  const read = { ...base, storage };
  const cleared = { ...base, storageClear };
  assert(isCoraxCommandResultEnvelope(read));
  assert(isCoraxCommandResultEnvelope(cleared));
  assert(matchesResultTarget({ type: "storage.info" }, read));
  assert(matchesResultTarget({ type: "storage.clear" }, cleared));
  assert(!matchesResultTarget({ type: "models.list" }, read));
  assert(!matchesResultTarget({ type: "storage.info" }, cleared));
  for (const bad of [
    { storageClear },
    { sessionId: "x" },
    { storage: { ...storage, locations: locations.slice(1) } },
    {
      storage: {
        ...storage,
        runtimeCache: { ...storage.runtimeCache, entries: -1 },
      },
    },
  ])
    assert(!isCoraxCommandResultEnvelope({ ...read, ...bad }));
  for (const item of [
    { kind: "memory" },
    { path: "relative" },
    { path: "/a\0b" },
    { bytes: 2.5 },
    { available: "true" },
    { extra: "data" },
  ])
    assert(
      !isCoraxCommandResultEnvelope({
        ...base,
        storage: {
          ...storage,
          locations: [{ ...locations[0], ...item }, ...locations.slice(1)],
        },
      }),
    );
  for (const fields of [
    { scope: "all" },
    { entries: -1 },
    { bytes: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert(
      !isCoraxCommandResultEnvelope({
        ...base,
        storageClear: { ...storageClear, ...fields },
      }),
    );
});
