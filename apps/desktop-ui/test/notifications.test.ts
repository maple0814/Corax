import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultNotices,
  allows,
} from "../src/features/notifications/policy.js";
import {
  defaultPreferences,
  decodePreferencesJson,
  encodePreferences,
} from "../src/features/preferences/model.js";
const p = { ...defaultNotices, enabled: true, quiet: true };
const time = (h: number, m = 0) => new Date(2026, 11, 23, h, m);
test("quiet hours are local, start inclusive and end exclusive, including overnight and all day", () => {
  for (const [h, m, ok] of [
    [21, 59, true],
    [22, 0, false],
    [0, 1, false],
    [7, 59, false],
    [8, 0, true],
  ] as const)
    assert.equal(allows(p, "input", false, time(h, m)), ok);
  const day = { ...p, start: "08:00", end: "12:00" };
  assert.equal(allows(day, "completed", false, time(10)), false);
  assert.equal(allows(day, "completed", false, time(12)), true);
  assert.equal(
    allows({ ...day, start: day.end }, "completed", false, time(22)),
    false,
  );
  assert.equal(
    allows({ ...p, failed: false }, "failed", false, time(12)),
    false,
  );
  assert.equal(allows(p, "input", true, time(12)), false);
  assert.equal(allows(defaultNotices, "approval", false, time(12)), false);
});
test("old or malformed settings never opt in; persisted categories and hours round trip", () => {
  for (const notices of [
    undefined,
    { enabled: 1, start: "24:01", end: "7:00", secret: "no" },
  ])
    assert.deepEqual(
      decodePreferencesJson(
        JSON.stringify({ schemaVersion: 1, general: { notices } }),
      ).general.notices,
      defaultNotices,
    );
  const custom = { ...p, review: false, end: "05:42" };
  assert.deepEqual(
    decodePreferencesJson(
      encodePreferences({
        ...defaultPreferences,
        general: { ...defaultPreferences.general, notices: custom },
      }),
    ).general.notices,
    custom,
  );
});
