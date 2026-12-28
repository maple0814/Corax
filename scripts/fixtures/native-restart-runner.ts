import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { record } from "@corax/protocol";
import {
  CodexAppServer,
  safeEnvironment,
} from "../../apps/runner/src/codex/app-server.js";
import { captureGroup } from "../../apps/runner/src/codex/process-tree.js";
import {
  CORAX_VERSION,
  projectRoot,
} from "../../apps/runner/src/config/index.js";
import { createDevInstance } from "../../apps/runner/src/isolation/manifest.js";
import { startRunnerServer } from "../../apps/runner/src/server/index.js";
import {
  boundedRestartGroup,
  usesOfflineTurns,
  type RestartFrame,
} from "./native-restart-contract.js";

const [id, stage, mode] = process.argv.slice(2);
assert(process.platform === "darwin" && process.send && process.connected);
assert(/^dev-local-cold-[a-f0-9-]{36}$/.test(id));
assert(
  ["seed", "blocked", "recover"].includes(stage) &&
    (["real", "synthetic"].includes(mode) || usesOfflineTurns(mode)),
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
let starts = 0;
class RestartCodex extends CodexAppServer {
  override async start(...args: Parameters<CodexAppServer["start"]>) {
    starts++;
    if (stage === "blocked")
      throw new Error("restart_candidate_start_forbidden");
    return super.start(...args);
  }
}
const codex = new RestartCodex({
  cwd: workspace,
  env:
    mode === "real"
      ? safeEnvironment()
      : usesOfflineTurns(mode)
        ? {
            CORAX_LOCAL_COLD_SCENARIO: mode,
            CORAX_LOCAL_COLD_STAGE: stage === "seed" ? "seed" : "resume",
          }
        : {},
  ...(mode === "real" ? {} : { executable: process.execPath }),
});
let methods = 0,
  failed = false,
  closing = false;
const send = (frame: RestartFrame, done?: () => void) => {
  if (process.connected) {
    if (done) process.send!(frame, done);
    else process.send!(frame);
  }
};
const failure = () => {
  failed = true;
  send({ version: 1, type: "failure" });
};
const offline = ["model/list", "thread/start", "turn/start"];
let allowed = false;
let business = 0;
const observe = (v: unknown) => {
  if (record(v) && v.version === 1 && v.method === "turn/start")
    send({ version: 1, type: "turn-request" });
  if (
    usesOfflineTurns(mode) &&
    allowed &&
    methods === 2 &&
    business < offline.length &&
    record(v) &&
    v.version === 1 &&
    v.method === offline[business]
  ) {
    business++;
    return;
  }
  if (
    !record(v) ||
    v.version !== 1 ||
    methods >= 2 ||
    v.method !== ["initialize", "collaborationMode/list"][methods]
  ) {
    failure();
    throw new Error("restart_rpc_forbidden");
  }
  methods++;
};
let inputRead = false;
function observeRead(v: unknown) {
  if (!record(v) || v.method !== "fixture/input-read") return;
  if (
    mode !== "unconfirmed" ||
    stage !== "seed" ||
    inputRead ||
    !allowed ||
    business !== offline.length ||
    !record(v.params) ||
    Object.keys(v.params).length !== 0
  )
    return failure();
  inputRead = true;
  send({ version: 1, type: "input-read" });
}
codex.on("notification", observeRead);
codex.on("requestMethod", observe);
codex.on("request", failure);
codex.on("exit", () => {
  if (!closing) failure();
});
let stop!: () => void;
const stopping = new Promise<void>((resolve) => {
  stop = resolve;
});
process.once("disconnect", stop);
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
process.on("message", (v: unknown) => {
  if (!record(v) || v.version !== 1 || Object.keys(v).length !== 2) {
    failure();
    stop();
    return;
  }
  if (v.type === "stop") {
    stop();
    return;
  }
  if (
    v.type === "allow-turn" &&
    usesOfflineTurns(mode) &&
    stage !== "blocked" &&
    runner &&
    !allowed &&
    !closing &&
    !failed
  ) {
    allowed = true;
    send({ version: 1, type: "allowed" });
    return;
  }
  if (
    v.type !== "pause-crash" ||
    stage !== "seed" ||
    (usesOfflineTurns(mode) && business !== offline.length) ||
    (mode === "unconfirmed" && !inputRead) ||
    !codex.identity ||
    failed
  ) {
    failure();
    stop();
    return;
  }
  const current = captureGroup(codex.identity);
  if (
    !current.some(
      (m) => m.pid === codex.identity!.pid && m.parent === process.pid,
    )
  ) {
    failure();
    stop();
    return;
  }
  process.kill(-codex.identity.pid, "SIGSTOP");
  send({ version: 1, type: "paused" }, () =>
    process.kill(process.pid, "SIGKILL"),
  );
});
const instance = createDevInstance({
  projectRoot: workspace,
  workspace,
  coraxVersion: CORAX_VERSION,
  instanceId: `dev-restart-${stage}`,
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
    stage !== "blocked" &&
      codex.identity?.version === "0.177.4" &&
      !codex.history,
  );
  const group = boundedRestartGroup(
    codex.identity.pid,
    captureGroup(codex.identity),
  );
  assert(
    group.some(
      (m) => m.pid === codex.identity!.pid && m.parent === process.pid,
    ),
  );
  send({
    version: 1,
    type: "ready",
    pid: codex.identity.pid,
    port: runner.port,
    group,
    methods,
  });
  if (usesOfflineTurns(mode))
    send({ version: 1, type: "active", token: runner.token });
  await stopping;
  if (usesOfflineTurns(mode)) assert.equal(business, offline.length);
} catch (error) {
  if (
    stage === "blocked" &&
    starts === 0 &&
    !codex.identity &&
    error instanceof Error &&
    error.cause instanceof Error &&
    error.cause.message === "persistence_native_process_active"
  )
    send({
      version: 1,
      type: "rejected",
      spawns: starts,
      code: "persistence_native_process_active",
    });
  else failure();
} finally {
  closing = true;
  try {
    await runner?.close();
    assert(
      !codex.isRunning &&
        (stage === "blocked" || !existsSync(instance.manifest.instanceDir)),
    );
    if (runner) send({ version: 1, type: "stopped", methods, failed });
  } catch {
    failure();
    process.exitCode = 1;
  }
  codex.off("notification", observeRead);
  codex.off("requestMethod", observe);
  codex.off("request", failure);
  if (process.connected) process.disconnect();
}
