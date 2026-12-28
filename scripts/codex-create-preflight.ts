import assert from "node:assert/strict";
import { defaultPolicy, record } from "@corax/protocol";
import {
  CodexAppServer,
  safeEnvironment,
} from "../apps/runner/src/codex/app-server.js";
import {
  CORAX_VERSION,
  parseRunnerConfig,
} from "../apps/runner/src/config/index.js";
import {
  createDevInstance,
  retainFailure,
} from "../apps/runner/src/isolation/manifest.js";
import { createRunnerAssetRegistry } from "../apps/runner/src/server/runner-assets.js";
import { scenario } from "./fixtures/matrix-scenario.js";

// Independent of the matrix: no Runner session, approval or model turn.
async function check() {
  assert(process.platform === "darwin" && process.argv.length === 2);
  const config = parseRunnerConfig(["--workspace", "."]);
  const codex = new CodexAppServer({
    cwd: config.workspace,
    env: safeEnvironment(),
  });
  const expected = scenario(defaultPolicy, true).model;
  const assets = createRunnerAssetRegistry(
    createDevInstance({ ...config, coraxVersion: CORAX_VERSION }),
    CORAX_VERSION,
  );
  const allowed = new Set([
    "initialize",
    "collaborationMode/list",
    "model/list",
    "thread/start",
    "thread/unsubscribe",
  ]);
  let invalid = false;
  const reject = () => {
    invalid = true;
  };
  const observe = (value: unknown) => {
    if (
      !record(value) ||
      value.version !== 1 ||
      typeof value.method !== "string" ||
      !allowed.delete(value.method)
    ) {
      reject();
      throw new Error("unexpected_rpc");
    }
  };
  const cancel = () => {
    reject();
    void codex.stop();
  };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  codex.on("requestMethod", observe);
  codex.on("request", reject);
  codex.on("diagnostic", reject);
  let listed: boolean, carrierMatches: boolean;
  try {
    await codex.start(assets.markProcessCreated);
    assert(codex.identity?.version === "0.177.4" && !codex.history && !invalid);
    assets.markProcessCreated(codex.identity);
    const thread = await codex.startThread(config.workspace, true);
    const carrier = codex.threadModel(thread.id);
    assert(carrier && !invalid);
    carrierMatches = carrier === expected;
    listed = (await codex.listModels()).some((m) => m.id === expected);
    assert(!allowed.has("model/list") && !allowed.has("thread/start"));
  } finally {
    try {
      assert(await codex.stop());
      assets.markProcessRemoved();
      assert(assets.cleanup().removed);
    } catch {
      reject();
      retainFailure(assets.instance, "smoke");
    } finally {
      codex.off("requestMethod", observe);
      codex.off("request", reject);
      codex.off("diagnostic", reject);
      process.off("SIGINT", cancel);
      process.off("SIGTERM", cancel);
    }
  }
  assert(!invalid);
  console.log({ listed, carrierMatches, turns: 0, history: 0, cleanup: true });
  if (!listed) process.exitCode = 1;
}

check().catch(() => {
  console.error("create preflight incomplete");
  process.exitCode = 2;
});
