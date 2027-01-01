import assert from "node:assert/strict";
import test from "node:test";
import { readRelease, releaseStatus } from "../src/features/updates/version.js";
import { settingsResults } from "../src/features/preferences/settings-catalog.js";

test("only confirmed installations on an older stable version get an update icon", () => {
  const item = readRelease({
    installed: true,
    current: "1.9.1",
    latest: "1.10.0",
    failed: false,
  });
  assert.equal(releaseStatus(item), "refreshNew");
  for (const change of [
    { failed: true },
    { current: null },
    { installed: false },
    { latest: null },
    { latest: "1.9.1" },
    { latest: "1.9.0" },
    { current: "2.0.0" },
  ])
    assert.notEqual(releaseStatus({ ...item, ...change }), "refreshNew");
  for (const latest of ["1.2.3-rc1", "0.12", ".2.3", false, "1.2.3+build", {}])
    assert.throws(() => readRelease({ ...item, latest }));
});

test("agent and relay search preserve legacy destinations and separate local configuration from API credentials", () => {
  const matches = (query: string) => [
    ...new Set(
      settingsResults(query, { memory: false }).flatMap((g) =>
        g.items.map((i) => i.id),
      ),
    ),
  ];
  assert.deepEqual(matches("模型提供方"), ["agents", "providers"]);
  assert.deepEqual(matches("API Key"), ["providers"]);
  assert.deepEqual(matches("Grok"), ["agents"]);
});
