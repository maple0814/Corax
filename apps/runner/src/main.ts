import { existsSync } from "node:fs";
import { cleanupDevInstance } from "./isolation/cleanup.js";
import { CORAX_VERSION, parseRunnerConfig } from "./config/index.js";
import { createDevInstance } from "./isolation/manifest.js";
import {
  CodexAppServer,
  CodexFailure,
  safeEnvironment,
} from "./codex/app-server.js";
import { startRunnerServer } from "./server/index.js";

async function main(): Promise<void> {
  const config = parseRunnerConfig();
  const serve = process.argv.includes("--serve");
  const instance = createDevInstance({
    projectRoot: config.projectRoot,
    workspace: config.workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: config.instanceId,
  });

  if (serve) {
    const codex = new CodexAppServer({
      cwd: config.workspace,
      env: safeEnvironment(),
    });
    let server: Awaited<ReturnType<typeof startRunnerServer>> | undefined;
    let shutdownRequested = false;
    let resolveShutdown!: () => void;
    const shutdownSignal = new Promise<void>((resolve) => {
      resolveShutdown = resolve;
    });
    const requestShutdown = (): void => {
      if (shutdownRequested) return;
      shutdownRequested = true;
      resolveShutdown();
      if (!server)
        void codex.stop().catch(() => {
          process.exitCode = 2;
        });
    };
    codex.once("exit", () => {
      if (!server || shutdownRequested) return;
      process.exitCode = 1;
      process.stderr.write(
        "Corax dev-isolated runner error: codex_process_exited\n",
      );
      requestShutdown();
    });
    const watchInput = process.argv.includes("--supervised");
    if (watchInput) {
      process.stdin.once("end", requestShutdown);
      process.stdin.resume();
    }
    const supervisorPid = process.ppid;
    const orphanWatch = setInterval(() => {
      if (process.ppid !== supervisorPid) requestShutdown();
    }, 250);
    orphanWatch.unref();
    process.on("SIGINT", requestShutdown);
    process.on("SIGTERM", requestShutdown);
    try {
      server = await startRunnerServer({
        instance,
        workspace: config.workspace,
        requestedPort: Number(process.env.CORAX_RUNNER_PORT ?? 4310),
        codex,
      });
      if (!codex.isRunning && !shutdownRequested)
        throw new CodexFailure("codex_process_exited");
      if (shutdownRequested) {
        await server.close();
        return;
      }
      process.stdout.write(
        `${JSON.stringify({
          coraxVersion: CORAX_VERSION,
          mode: config.mode,
          instanceId: instance.manifest.instanceId,
          port: server.port,
          status: "runner_ready",
        })}\n`,
      );
      await shutdownSignal;
      await server.close();
    } catch (error) {
      if (shutdownRequested && !server) {
        const stopped = await codex.stop();
        if (stopped && !existsSync(instance.manifestPath)) return;
        process.exitCode = 2;
      }
      if (server) {
        try {
          await server.close();
        } catch {
          process.exitCode = 2;
        }
      } else {
        if (!(await codex.stop())) process.exitCode = 2;
      }
      throw error;
    } finally {
      clearInterval(orphanWatch);
      process.off("SIGINT", requestShutdown);
      process.off("SIGTERM", requestShutdown);
      if (watchInput) {
        process.stdin.off("end", requestShutdown);
        process.stdin.pause();
      }
    }
    return;
  }

  try {
    process.stdout.write(
      `${JSON.stringify({
        coraxVersion: CORAX_VERSION,
        mode: config.mode,
        instanceId: instance.manifest.instanceId,
        status: "task0_isolated_instance_ready",
      })}\n`,
    );
  } finally {
    const result = cleanupDevInstance(instance);
    if (!result.removed) {
      process.stderr.write("Corax isolated cleanup retained\n");
      process.exitCode = 2;
    }
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof CodexFailure
      ? error.code
      : process.exitCode === 2
        ? "cleanup_incomplete"
        : "runner_start_failed";
  process.stderr.write(`Corax dev-isolated runner error: ${message}\n`);
  process.exitCode ??= 1;
});
