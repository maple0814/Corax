import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeCatalog,
  installed,
  groupFonts,
  matchesFont,
  resolveFontStack,
} from "../src/features/preferences/font-catalog.js";
import {
  decodePreferencesJson,
  defaultPreferences,
  encodePreferences,
} from "../src/features/preferences/model.js";

const fixed = { family: "Test Mono", aliases: ["测试等宽"], monospace: true };
test("font catalog filters untrusted entries, bounds aliases and searches localized family names", () => {
  const rows = decodeCatalog([
    fixed,
    { ...fixed, family: "TEST MONO" },
    null,
    { ...fixed, aliases: ["x", false] },
    { ...fixed, aliases: Array(9).fill("other") },
    { family: "Test", monospace: "false", aliases: [] },
    ...[
      'a"b',
      "C:\\Fonts",
      "../font",
      "x; color: red",
      "x\n",
      "a".repeat(129),
    ].map((family) => ({ ...fixed, family })),
  ]);
  assert.deepEqual(rows, [fixed]);
  assert.ok(matchesFont(fixed, "testmono"));
  assert.ok(matchesFont(fixed, "等宽"));
  assert.deepEqual(decodeCatalog(Array(8193).fill(fixed)), []);
});
test("a selected family survives restart without persisting its catalog; only installed names resolve", () => {
  const appearance = {
    ...defaultPreferences.appearance,
    interfaceFont: "local:测试字体" as const,
    codeFont: "local:Test Mono" as const,
    inputFont: "inherit" as const,
  };
  const encoded = encodePreferences({ ...defaultPreferences, appearance });
  assert.doesNotMatch(encoded, /测试等宽|aliases|monospace/);
  const restored = decodePreferencesJson(encoded).appearance;
  assert.deepEqual(restored, appearance);
  assert.equal(installed(restored.codeFont, []), undefined);
  assert.equal(installed(restored.codeFont, [fixed]), fixed);
  for (const value of [
    "local:",
    "local:../a",
    'local:a"',
    "local:foo;bar",
    "local:foo\u202e",
    "local:http://host",
    "local:" + "a".repeat(129),
  ]) {
    const prefs = decodePreferencesJson(
      JSON.stringify({
        schemaVersion: 1,
        appearance: { ...appearance, codeFont: value },
      }),
    );
    assert.deepEqual(prefs.appearance, { ...appearance, codeFont: "system" });
  }
});

test("prose fonts exclude monospace faces while code recommendations keep their order and aliases", () => {
  const rows = decodeCatalog([
    fixed,
    { ...fixed, family: "思源代码", aliases: ["Source Code Pro"] },
    { ...fixed, family: "Fira Code", aliases: [] },
    { family: "Arial", monospace: false, aliases: [] },
  ]);
  const prose = groupFonts(rows, "", false, "prose");
  assert.deepEqual(prose.suggestions, []);
  assert.deepEqual(
    prose.local.map((row) => row.family),
    ["Arial"],
  );

  const { suggestions, local } = groupFonts(rows, "", false, "code");
  assert.deepEqual(
    suggestions.map((s) => [s.name, s.row?.family]),
    [
      ["Fira Code", "Fira Code"],
      ["JetBrains Mono", undefined],
      ["Source Code Pro", "思源代码"],
    ],
  );
  assert.deepEqual(
    local.map((r) => r.family),
    ["Arial", "Test Mono"],
  );
  assert.deepEqual(groupFonts(rows, "", true, "code").local, [fixed]);
  assert.equal(
    groupFonts(rows, "sourcecode", true, "code").suggestions[0].row?.family,
    "思源代码",
  );
});
test("saved monospace prose preferences fall back while code fonts keep their stack", () => {
  const rows = [fixed, { family: "Arial", aliases: [], monospace: false }];
  assert.equal(resolveFontStack("local:Test Mono", rows, "prose"), undefined);
  assert.equal(
    resolveFontStack("local:Arial", rows, "prose"),
    '"Arial", var(--system-font)',
  );
  assert.equal(
    resolveFontStack("local:Test Mono", rows, "code"),
    '"Test Mono", var(--system-mono)',
  );
});
test("retired presets fall back per field while keeping other preferences", () => {
  const appearance = decodePreferencesJson(
    JSON.stringify({
      schemaVersion: 1,
      appearance: {
        interfaceFont: "serif",
        codeFont: "classic",
        inputFont: "mono",
        interfaceSize: 16,
      },
    }),
  ).appearance;
  assert.deepEqual(appearance, {
    ...defaultPreferences.appearance,
    interfaceSize: 16,
  });
});
