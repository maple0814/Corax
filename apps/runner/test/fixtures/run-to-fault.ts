import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CORAX_VERSION } from "@corax/protocol";
import {
  createDevInstance,
  registerAsset,
  updateAsset,
} from "../../src/isolation/manifest.js";

export async function runToFault(
  root: string,
  workspace: string,
  stage: string,
  calls: number,
) {
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: `dev-fault-${stage}`,
  });
  const childId = `${instance.manifest.instanceId}:runner`;
  const intent = registerAsset(instance, {
    assetId: childId,
    assetType: "runner_process",
    scope: "app",
    locator: "test:crash-runner",
    createdBy: `corax/${CORAX_VERSION}`,
    createdAt: new Date().toISOString(),
    owner: "corax_owned",
    creationIntentId: childId,
    expectedIdentity: { parentPid: process.pid },
    dependencies: [instance.manifest.assets[0].assetId],
    cleanupPolicy: "confirm_child_exit_before_removing_fixture",
    userData: false,
    secretBearing: false,
    status: "planned",
  });
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("./crash-runner.ts", import.meta.url)),
      stage,
    ],
    {
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: "pipe",
    },
  );
  const closed = once(child, "close");
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
  child.stdin.end(JSON.stringify(intent));
  let status, signal;
  try {
    [status, signal] = await closed;
  } finally {
    clearTimeout(timer);
  }
  const result = { status, signal, stdout, stderr, pid: child.pid };
  // Windows TerminateProcess reports an exit code, not a POSIX signal.
  if (process.platform === "win32")
    assert.equal(result.status, 1, result.stderr);
  else assert.equal(result.signal, "SIGKILL", result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    stage,
    calls,
    pid: result.pid,
  });
  if (process.platform !== "win32") {
    assert(result.pid);
    const group = -result.pid;
    assert.throws(() => process.kill(group, 0), { code: "ESRCH" });
  }
  const manifest = JSON.parse(readFileSync(intent.manifestPath, "utf8"));
  assert.equal(manifest.assets[1].expectedIdentity.pid, result.pid);
  updateAsset({ ...intent, manifest }, childId, { status: "removed" });
}
