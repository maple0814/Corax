import { test } from "node:test";
import assert from "node:assert/strict";
import {
  supports,
  type AgentProfile,
  workbenchCapabilities,
} from "@corax/protocol";
import {
  currentCodexProfile,
  nativeCapabilities,
} from "../src/features/workbench/native-capabilities.js";
import { translate } from "../src/i18n/index.js";

const version = "0.177.4";
const profile: AgentProfile = {
  version: 1,
  runtime: "codex",
  instanceId: "codex:fixture",
  runtimeVersion: version,
  capabilities: [
    "plan",
    "readOnly",
    "approvals",
    "stream",
    "usage",
    "children",
    "compression",
    "interrupt",
  ],
};

test("a stale version, foreign runtime or malformed capability list never enables native mode", () => {
  for (const received of [
    undefined,
    { ...profile, runtime: "api" },
    { ...profile, runtime: "claude" },
    { ...profile, runtimeVersion: "0.177.3" },
    { ...profile, capabilities: ["plan", "resume"] },
    { ...profile, capabilities: ["plan", "plan"] },
  ]) {
    const accepted = currentCodexProfile(received, version);
    assert.equal(accepted, undefined);
    assert(!supports(accepted, "plan"));
  }
  assert.equal(currentCodexProfile(profile, undefined), undefined);
  assert.equal(
    currentCodexProfile({ ...profile, runtimeVersion: "unknown" }, "unknown"),
    undefined,
  );
});

test("menu distinguishes compaction reports from commands, child notifications from delegation, and explicit imports from legacy resume", () => {
  const accepted = currentCodexProfile(profile, version)!;
  assert(supports(accepted, "plan"));
  const labels = nativeCapabilities(accepted);
  assert.deepEqual(nativeCapabilities({ ...profile, capabilities: [] }), []);
  for (const lang of ["zh-CN", "en-US"] as const) {
    const active = nativeCapabilities({
      ...profile,
      capabilities: ["compression", "compact"],
    });
    assert.deepEqual(active, ["nativeCompression", "nativeCompact"]);
    assert.match(translate(lang, active[1]), /\/compact/);
    const text = labels.map((key) => translate(lang, key)).join(" · ");
    assert.match(
      text,
      lang === "zh-CN"
        ? /压缩通知.*子任务通知/
        : /Compaction notices.*Child task notices/,
    );
    assert.doesNotMatch(
      text,
      /\/compact|\/review|Delegat|委派|导入|Import|resume|续接|fixture/,
    );
  }
  assert.deepEqual(
    nativeCapabilities({ ...profile, capabilities: ["resume", "history"] }),
    ["nativeHistory"],
  );
});

test("every valid workbench capability survives UI decoding and only supported native capabilities are displayed", () => {
  const labels = new Map([
    ["plan", "nativeFlowPlan"],
    ["stream", "nativeStream"],
    ["interrupt", "nativeInterrupt"],
    ["usage", "nativeUsage"],
    ["compression", "nativeCompression"],
    ["compact", "nativeCompact"],
    ["children", "nativeChildren"],
    ["history", "nativeHistory"],
  ]);
  const all = currentCodexProfile(
    {
      ...profile,
      capabilities: [...workbenchCapabilities],
    },
    version,
  );
  assert(all);
  const displayed = nativeCapabilities(all) as readonly string[];
  for (const capability of workbenchCapabilities) {
    assert(supports(all, capability), capability);
    const label = labels.get(capability);
    assert.equal(
      displayed.includes(label ?? "__not_displayed__"),
      label !== undefined,
      capability,
    );
  }
  assert.equal(
    currentCodexProfile({ ...profile, capabilities: ["resume"] }, version),
    undefined,
  );
  assert.equal(
    currentCodexProfile(
      { ...profile, capabilities: ["workspaceWrite"] },
      version,
    ),
    undefined,
  );
});
