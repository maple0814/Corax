import { cleanupDevInstance } from "./isolation/cleanup.js";
import { CORAX_VERSION, parseRunnerConfig } from "./config/index.js";
import { createDevInstance } from "./isolation/manifest.js";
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
    let server: Awaited<ReturnType<typeof startRunnerServer>> | undefined;
    try {
      server = await startRunnerServer({
        instance,
        workspace: config.workspace,
        requestedPort: Number(process.env.CORAX_RUNNER_PORT ?? 4310),
      });
      process.stdout.write(
        `${JSON.stringify({
          coraxVersion: CORAX_VERSION,
          mode: config.mode,
          instanceId: instance.manifest.instanceId,
          workspace: config.workspace,
          port: server.port,
          status: "runner_ready",
        })}\n`,
      );
      const supervisorPid = process.ppid;
      await new Promise<void>((resolve) => {
        const orphanWatch = setInterval(() => {
          if (process.ppid !== supervisorPid) {
            clearInterval(orphanWatch);
            resolve();
          }
        }, 250);
        const shutdown = () => {
          clearInterval(orphanWatch);
          resolve();
        };
        process.once("SIGINT", shutdown);
        process.once("SIGTERM", shutdown);
        // Tauri's dev supervisor can terminate its child process group without
        // forwarding a signal to every nested Node process. Detect reparenting
        // so a Corax-owned app-server is still cleaned up in that case.
      });
      await server.close();
      return;
    } catch (error) {
      if (server) {
        try {
          await server.close();
        } catch {
          process.exitCode = 2;
        }
      } else {
        // startRunnerServer owns cleanup after it has registered runtime
        // assets. If startup failed before that boundary, retain the manifest
        // rather than guessing whether a child process was created.
        process.exitCode = 2;
      }
      throw error;
    }
  }

  try {
    process.stdout.write(
      `${JSON.stringify({
        coraxVersion: CORAX_VERSION,
        mode: config.mode,
        instanceId: instance.manifest.instanceId,
        workspace: config.workspace,
        manifestPath: instance.manifestPath,
        status: "task0_isolated_instance_ready",
      })}\n`,
    );
  } finally {
    const result = cleanupDevInstance(instance);
    if (!result.removed) {
      process.stderr.write(
        `Corax isolated cleanup retained: ${result.retained.join(", ")}\n`,
      );
      process.exitCode = 2;
    }
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  process.stderr.write(`Corax dev-isolated runner error: ${message}\n`);
  process.exitCode = 1;
});
