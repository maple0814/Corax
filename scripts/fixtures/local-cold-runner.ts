import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import {
  CodexAppServer,
  safeEnvironment,
} from "../../apps/runner/src/codex/app-server.js";
import {
  CORAX_VERSION,
  projectRoot,
} from "../../apps/runner/src/config/index.js";
import { createDevInstance } from "../../apps/runner/src/isolation/manifest.js";
import { startRunnerServer } from "../../apps/runner/src/server/index.js";
import {
  coldModes,
  coldScenarios,
  stagesFor,
  isColdInput,
  type ColdFrame,
  type ColdReason,
} from "./local-cold-contract.js";
import { observeLocalCold } from "./local-cold-observer.js";

const [id, stage, mode, scenario, expectedDigest, extra] =
  process.argv.slice(2);
const purpose = coldScenarios.find((s) => s === scenario);
assert(purpose && extra === undefined);
const probeStage = stagesFor(purpose).find((s) => s === stage);
assert(probeStage && coldModes.some((m) => m === mode));
if (purpose === "f1")
  assert(
    process.platform === "darwin" &&
      (stage === "reopen"
        ? expectedDigest === undefined
        : expectedDigest &&
          (stage === "seed"
            ? /^[a-f0-9]{64}(:[a-f0-9]{64}){2}$/
            : /^[a-f0-9]{64}$/
          ).test(expectedDigest)),
  );
else
  assert(
    (purpose === "workflow" && stage === "resume") ||
      (purpose === "roundtrip" && stage !== "reopen")
      ? expectedDigest && /^[a-f0-9]{64}$/.test(expectedDigest)
      : expectedDigest === undefined,
  );
assert(
  process.send &&
    process.connected &&
    /^dev-local-cold-[a-f0-9-]{36}$/.test(id),
);
const workspace = join(
  realpathSync(projectRoot()),
  ".corax/dev",
  id,
  "workspace",
);
assert.equal(realpathSync(workspace), workspace);
if (mode !== "real")
  assert(
    readFileSync(join(workspace, "app-server")).equals(
      readFileSync(new URL("./local-cold-native.mjs", import.meta.url)),
    ),
  );
class ProbeCodex extends CodexAppServer {
  override async startTurn(...args: Parameters<CodexAppServer["startTurn"]>) {
    observer.input(args[0], args[1], args[2]?.id, args[4]);
    const result = await super.startTurn(...args);
    observer.accept(args[0], result.id);
    return result;
  }
}
const codex = new ProbeCodex({
  cwd: workspace,
  env:
    mode === "real"
      ? safeEnvironment()
      : {
          CORAX_LOCAL_COLD_MODE: mode,
          CORAX_LOCAL_COLD_STAGE: stage,
          CORAX_LOCAL_COLD_SCENARIO: purpose,
        },
  ...(mode === "real" ? {} : { executable: process.execPath }),
});
const send = (frame: ColdFrame) => {
  if (process.connected) process.send!(frame);
};
let failure: ColdReason | null = null;
const fail = (reason: ColdReason) => {
  if (!failure) send({ version: 1, type: "failure", reason });
  failure ??= reason;
};
const observer = observeLocalCold(
  codex,
  probeStage,
  fail,
  purpose,
  expectedDigest,
);
let closing = false;
const exited = () => {
  if (!closing) fail("native_failure");
};
codex.on("exit", exited);
let stop!: () => void;
const stopping = new Promise<void>((resolve) => {
  stop = resolve;
});
process.once("disconnect", stop);
process.once("SIGTERM", stop);
process.on("message", (value: unknown) => {
  if (!isColdInput(value)) {
    fail("protocol");
    stop();
    return;
  }
  if (value.type === "crash") {
    const counts = observer.snapshot();
    if (
      purpose !== "f1" ||
      stage !== "resume" ||
      !runner ||
      closing ||
      failure ||
      counts.turns !== 1 ||
      counts.inputs !== 1 ||
      counts.echoes !== 1 ||
      counts.history ||
      counts.completed ||
      counts.interrupted ||
      !counts.inputTurn ||
      !counts.carrier
    ) {
      fail("protocol");
      stop();
      return;
    }
    closing = true;
    process.send!(
      { version: 1, type: "crashing", counts } satisfies ColdFrame,
      () => process.kill(process.pid, "SIGKILL"),
    );
    return;
  }
  if (value.type === "stop") stop();
  else if (mode === "history" && value.id === 1) {
    void codex
      .matchesThreadWorkspace("probe", workspace)
      .catch(() => fail("native_history"));
  } else
    send({
      version: 1,
      type: "snapshot",
      id: value.id,
      counts: observer.snapshot(),
    });
});
const instance = createDevInstance({
  projectRoot: workspace,
  workspace,
  coraxVersion: CORAX_VERSION,
  instanceId: `dev-local-${stage}`,
});
let runner: Awaited<ReturnType<typeof startRunnerServer>> | undefined;
try {
  runner = await startRunnerServer({
    instance,
    workspace,
    codex,
    requestedPort: 0,
  });
  assert(
    codex.identity?.version === "0.177.4" &&
      codex.identity.pid &&
      !codex.history,
  );
  send({
    version: 1,
    type: "ready",
    port: runner.port,
    token: runner.token,
    nativePid: codex.identity.pid,
  });
  await stopping;
} catch {
  fail("native_failure");
} finally {
  closing = true;
  if (mode === "late-tool" && stage === "seed") fail("tool");
  try {
    await runner?.close();
    assert(!codex.isRunning && !existsSync(instance.manifest.instanceDir));
    send({ version: 1, type: "stopped", counts: observer.snapshot(), failure });
  } catch {
    fail("cleanup");
    process.exitCode = 1;
  }
  observer.close();
  codex.off("exit", exited);
  if (process.connected) process.disconnect();
}
