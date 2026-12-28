import { verifyTurn, smokeReason } from "./fixtures/smoke-turn.js";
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

async function main(): Promise<void> {
  const config = parseRunnerConfig();
  const instance = createDevInstance({
    ...config,
    coraxVersion: CORAX_VERSION,
  });
  const assets = createRunnerAssetRegistry(instance, CORAX_VERSION);
  const codex = new CodexAppServer({
    cwd: config.workspace,
    env: safeEnvironment(),
  });
  const cleanup = async (): Promise<void> => {
    try {
      if (!(await codex.stop())) throw new Error("unverified_exit");
      assets.markProcessRemoved();
      if (!assets.cleanup().removed) throw new Error("unverified_cleanup");
    } catch {
      retainFailure(assets.instance, "smoke");
      process.stderr.write(
        "Corax smoke cleanup incomplete; manifest retained\n",
      );
      process.exitCode = 2;
    }
  };
  const deltas: number[] = [];
  const cancel = (): void => {
    process.exitCode = 130;
    void codex.stop();
  };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  let phase = "initialize";
  try {
    await codex.start(assets.markProcessCreated);
    if (!codex.identity) throw new Error("missing_identity");
    assets.markProcessCreated(codex.identity);
    phase = "thread.start";
    const thread = await codex.startThread(config.workspace);
    for (const marker of ["CORAX_SMOKE_FIRST_OK", "CORAX_SMOKE_SECOND_OK"]) {
      phase = `turn.${deltas.length + 1}`;
      deltas.push(await verifyTurn(codex, thread.id, marker));
    }
  } catch (error) {
    process.stderr.write(
      `Corax Codex smoke failed during ${phase}: ${smokeReason(error)}\n`,
    );
    process.exitCode ??= 1;
  } finally {
    await cleanup();
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
  if (!process.exitCode)
    console.log(
      JSON.stringify({
        status: "ok",
        codex: "app-server",
        transport: "stdio",
        turns: deltas.length,
        deltaCounts: deltas,
        streamedTextValidated:
          deltas.length === 2 && deltas.every((count) => count > 0),
        stderr: codex.stderrText || "empty",
      }),
    );
}

main().catch(() => {
  process.stderr.write(
    "Corax Codex smoke failed before a safe result was recorded\n",
  );
  process.exitCode = 1;
});
