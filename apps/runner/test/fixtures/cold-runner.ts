// Test-only subprocess. Use the actual Runner server, native stdio transport
// and history database. CLI, data domain and optional API transports are synthetic.
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { CodexAppServer } from "../../src/codex/app-server.js";
import { CORAX_VERSION, projectRoot } from "../../src/config/index.js";
import { createDevInstance } from "../../src/isolation/manifest.js";
import { startRunnerServer } from "../../src/server/index.js";

import { sameNameProviders } from "./same-name-providers.js";
const [id, stage, providers] = process.argv.slice(2);
assert(
  providers === undefined ||
    (providers === "same-name" && stage.startsWith("local-")),
);
assert(process.send && process.connected);
assert.match(id, /^dev-cold-[a-f0-9-]{36}$/);
assert(
  [
    "seed",
    "foreign",
    "diverged",
    "resume",
    "reopen",
    "local-seed",
    "local-foreign",
    "local-resume",
    "local-reopen",
  ].includes(stage),
);
const root = join(realpathSync(projectRoot()), ".corax", "dev", id);
const workspace = join(root, "workspace");
const executable = join(workspace, "app-server");
const config = join(workspace, "package.json");
assert.equal(realpathSync(workspace), workspace);
assert.equal(realpathSync(executable), executable);
assert.equal(realpathSync(config), config);
assert.equal(readFileSync(config, "utf8"), '{"type":"module"}');
assert(
  readFileSync(executable).equals(
    readFileSync(
      new URL(
        stage.startsWith("local-")
          ? "./local-cold-native.mjs"
          : "./cold-native.mjs",
        import.meta.url,
      ),
    ),
  ),
);
class SyntheticDomain extends CodexAppServer {
  protected override resolveDomain() {
    return stage.endsWith("foreign") ? "codex:other-test" : "codex:cold-test";
  }
}
const codex = new SyntheticDomain({
  cwd: workspace,
  env: { CORAX_COLD_STAGE: stage },
  executable: process.execPath,
  nativeHistory: true,
  requestTimeoutMs: 2000,
});
const instance = createDevInstance({
  projectRoot: root,
  workspace,
  coraxVersion: CORAX_VERSION,
  instanceId: `dev-boot-${stage}`,
});
const shutdown = new Promise<void>((resolve) => {
  process.once("disconnect", resolve);
  process.once("SIGTERM", resolve);
});
const runner = await startRunnerServer({
  instance,
  workspace,
  codex,
  requestedPort: 0,
  providers: providers ? sameNameProviders(root, workspace, stage) : undefined,
});
try {
  assert(codex.history && codex.identity?.pid);
  if (process.connected)
    process.send({
      port: runner.port,
      token: runner.token,
      nativePid: codex.identity.pid,
    });
  await shutdown;
} finally {
  await runner.close();
  if (process.connected) process.disconnect();
}
assert(!codex.isRunning && !existsSync(instance.manifest.instanceDir));
assert.equal(codex.stderrText, "");
