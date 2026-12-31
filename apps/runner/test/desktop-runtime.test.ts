import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CORAX_VERSION, isBootstrap, isRunnerReady } from "@corax/protocol";
import { decodeLaunch } from "../src/config/desktop.js";
import { reconcileDesktop } from "../src/isolation/reconcile.js";
test("release launch and transport reject incompatible versions and untrusted startup data", (t) => {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), "corax 中文 ")));
  t.after(() => rmSync(workspace, { recursive: true }));
  const projectRoot = join(workspace, "ai.corax.desktop");
  mkdirSync(projectRoot);
  const frame = {
    version: CORAX_VERSION,
    protocolVersion: 1,
    workspace,
    projectRoot,
    instanceId: "app-" + randomBytes(16).toString("hex"),
    token: randomBytes(24).toString("hex"),
  };
  const bootstrap = {
    ...frame,
    port: 4310,
    codexVersion: "unknown",
    secretBearing: true,
  };
  assert(isBootstrap(bootstrap));
  assert.equal(decodeLaunch(frame).workspace, workspace);
  assert.equal(decodeLaunch(frame).providerOnly, undefined);
  assert.equal(
    decodeLaunch({ ...frame, unassociated: true }).unassociated,
    true,
  );
  assert.equal(
    decodeLaunch({ ...frame, providerOnly: false }).providerOnly,
    undefined,
  );
  assert.equal(
    decodeLaunch({ ...frame, providerOnly: true }).providerOnly,
    true,
  );
  for (const change of [
    { protocolVersion: 0 },
    { version: "0.0.1" },
    { workspace: "" },
    { token: "" },
  ]) {
    assert(!isBootstrap({ ...bootstrap, ...change }));
    assert.throws(() => decodeLaunch({ ...frame, ...change }));
  }
  for (const extra of [
    { extra: true },
    { providerOnly: true, extra: true },
    { providerOnly: "true" },
    { providerOnly: null },
    { providerOnly: undefined },
  ])
    assert.throws(() => decodeLaunch({ ...frame, ...extra }), /invalid_launch/);
  assert(
    !isRunnerReady({ kind: "ready", protocolVersion: 1, version: "0.1.0" }),
  );
  const path = join(projectRoot, frame.instanceId + ".launch.json");
  const receipt = {
    schemaVersion: 1,
    owner: "corax_owned",
    assetType: "runner_process",
    instanceId: frame.instanceId,
    version: CORAX_VERSION,
    parentPid: process.pid,
    status: "planned",
    cleanupPolicy: "remove_on_handoff",
  };
  for (const item of [
    receipt,
    { ...receipt, owner: "user_data" },
    { ...receipt, cleanupFailure: "PARTIAL" },
  ]) {
    writeFileSync(path, JSON.stringify(item));
    assert.equal(reconcileDesktop(projectRoot), 1);
    assert(existsSync(path));
  }
});
