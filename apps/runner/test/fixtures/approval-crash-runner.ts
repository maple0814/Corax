import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { CodexAppServer } from "../../src/codex/app-server.js";
import { CORAX_VERSION } from "../../src/config/index.js";
import { createDevInstance } from "../../src/isolation/manifest.js";
import { startRunnerServer } from "../../src/server/index.js";

const [
  rootValue,
  workspaceValue,
  capturePath,
  sideEffectPath,
  sideEffectLog,
  stage,
] = process.argv.slice(2);
assert(process.send && process.connected);
assert(
  rootValue && workspaceValue && capturePath && sideEffectPath && sideEffectLog,
);
assert(stage === "seed" || stage === "recover");
const root = realpathSync(rootValue);
const workspace = realpathSync(workspaceValue);
assert(workspace.startsWith(root + "/"));

const blocking = new Int32Array(new SharedArrayBuffer(4));
class ApprovalCrashCodex extends CodexAppServer {
  override respondToServerRequest(
    id: number | string,
    result: Record<string, unknown>,
  ): void {
    super.respondToServerRequest(id, result);
    if (stage !== "seed" || id !== 42 || result.decision !== "accept") return;

    const deadline = Date.now() + 10_000;
    while (!existsSync(sideEffectPath) && Date.now() < deadline)
      Atomics.wait(blocking, 0, 0, 10);
    if (!existsSync(sideEffectPath))
      throw new Error("approval_side_effect_missing");

    process.send?.({ version: 1, type: "side-effect-written" });
    while (true) Atomics.wait(blocking, 0, 0, 60_000);
  }
}

const codex = new ApprovalCrashCodex({
  cwd: workspace,
  executable: process.execPath,
  env: {
    CORAX_APP_SERVER_TEST_MODE: "approval_offer_file_side_effect_hold",
    CORAX_CAPTURE_PATH: capturePath,
    CORAX_SIDE_EFFECT_PATH: sideEffectPath,
    CORAX_SIDE_EFFECT_LOG: sideEffectLog,
  },
});
const instance = createDevInstance({
  projectRoot: root,
  workspace,
  coraxVersion: CORAX_VERSION,
  instanceId: `dev-approval-crash-${stage}`,
});

let stop!: () => void;
const stopping = new Promise<void>((resolve) => {
  stop = resolve;
});
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
process.once("disconnect", stop);
process.on("message", (value: unknown) => {
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "version" in value &&
    value.version === 1 &&
    "type" in value &&
    value.type === "stop"
  )
    stop();
});

let runner: Awaited<ReturnType<typeof startRunnerServer>> | undefined;
try {
  runner = await startRunnerServer({
    instance,
    workspace,
    codex,
    requestedPort: 0,
  });
  assert(codex.identity);
  process.send({
    version: 1,
    type: "ready",
    port: runner.port,
    token: runner.token,
    nativePid: codex.identity.pid,
  });
  await stopping;
  await runner.close();
  if (process.connected)
    process.send({ version: 1, type: "stopped" }, () => process.disconnect());
} catch {
  await runner?.close().catch(() => undefined);
  if (process.connected)
    process.send({ version: 1, type: "failure" }, () => process.disconnect());
  process.exitCode = 1;
}
