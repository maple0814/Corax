import { unassociatedHistory } from "./config/unassociated.js";
import { reconcileDesktop } from "./isolation/reconcile.js";
import { CORAX_PROTOCOL_VERSION } from "@corax/protocol";
import { readDesktopLaunch } from "./config/desktop.js";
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
import { startProviderServer } from "./server/provider-server.js";

declare const CORAX_PACKAGED: boolean;
const packaged = typeof CORAX_PACKAGED !== "undefined" && CORAX_PACKAGED;

async function main(): Promise<void> {
  const config = packaged ? await readDesktopLaunch() : parseRunnerConfig();
  const serve = packaged || process.argv.includes("--serve");
  const projectPort = process.argv
    .find((arg) => arg.startsWith("--project-port="))
    ?.split("=")[1];
  if (
    projectPort !== undefined &&
    (!/^431[1-7]$/.test(projectPort) ||
      (!packaged && !process.argv.includes("--supervised")) ||
      process.argv.includes("--provider-only"))
  )
    throw Error("invalid_launch");
  const unassociated =
    config.mode === "desktop"
      ? config.unassociated === true
      : process.argv.includes("--unassociated");
  if (unassociated) {
    if (projectPort || process.argv.includes("--provider-only"))
      throw Error("invalid_launch");
    unassociatedHistory(config.projectRoot, config.workspace);
  }
  const retained =
    packaged && !projectPort ? reconcileDesktop(config.projectRoot) : 0;
  let instance = createDevInstance({
    mode: config.mode,
    projectRoot: config.projectRoot,
    workspace: config.workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: config.instanceId,
  });

  if (serve) {
    const restoreChannels = process.argv.includes("--restore-channels");
    if (process.argv.includes("--provider-only")) {
      let providerServer:
        Awaited<ReturnType<typeof startProviderServer>> | undefined;
      let shutdownRequested = false;
      let resolveShutdown!: () => void;
      const shutdownSignal = new Promise<void>((resolve) => {
        resolveShutdown = resolve;
      });
      const requestShutdown = (): void => {
        if (shutdownRequested) return;
        shutdownRequested = true;
        resolveShutdown();
      };
      const watchInput = packaged || process.argv.includes("--supervised");
      if (watchInput) {
        process.stdin.once("end", requestShutdown);
        process.stdin.resume();
      }
      process.on("SIGINT", requestShutdown);
      process.on("SIGTERM", requestShutdown);
      try {
        providerServer = await startProviderServer({
          projectRoot: config.projectRoot,
          instance,
          desktop: config.mode === "desktop",
          restoreChannels,
          token: config.mode === "desktop" ? config.token : undefined,
          requestedPort: packaged
            ? 4310
            : Number(process.env.CORAX_RUNNER_PORT ?? 4310),
        });
        process.stdout.write(
          `${JSON.stringify({
            coraxVersion: CORAX_VERSION,
            mode: config.mode,
            instanceId: instance.manifest.instanceId,
            port: providerServer.port,
            protocolVersion: CORAX_PROTOCOL_VERSION,
            pid: process.pid,
            retained,
            codexVersion: "unknown",
            status: "runner_ready",
          })}\n`,
        );
        await shutdownSignal;
      } finally {
        try {
          if (providerServer) {
            await providerServer.close();
            instance = providerServer.instance;
          }
        } finally {
          const result = cleanupDevInstance(instance);
          if (!result.removed) {
            process.stderr.write("Corax isolated cleanup retained\n");
            process.exitCode = 2;
          }
          process.off("SIGINT", requestShutdown);
          process.off("SIGTERM", requestShutdown);
          if (watchInput) {
            process.stdin.off("end", requestShutdown);
            process.stdin.pause();
          }
        }
      }
      return;
    }
    const codex = new CodexAppServer({
      cwd: config.workspace,
      unassociated,
      nativeHistory: process.argv.includes("--native-history"),
      env: safeEnvironment(config.mode),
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
    const onDemand = packaged || process.argv.includes("--supervised");
    if (!onDemand)
      codex.once("exit", () => {
        if (!server || shutdownRequested) return;
        process.exitCode = 1;
        process.stderr.write(
          "Corax dev-isolated runner error: codex_process_exited\n",
        );
        requestShutdown();
      });
    const watchInput = packaged || process.argv.includes("--supervised");
    if (watchInput) {
      process.stdin.once("end", requestShutdown);
      process.stdin.resume();
      if (process.stdin.readableEnded) requestShutdown();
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
        privateProject: !!projectPort,
        requestedPort: projectPort
          ? Number(projectPort)
          : packaged
            ? 4310
            : Number(process.env.CORAX_RUNNER_PORT ?? 4310),
        desktopToken: config.mode === "desktop" ? config.token : undefined,
        restoreChannels,
        codex,
        onDemand,
        scope: unassociated ? "unassociated" : "workspace",
      });
      if (!onDemand && !codex.isRunning && !shutdownRequested)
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
          ...(!packaged && projectPort ? { token: server.token } : {}),
          protocolVersion: CORAX_PROTOCOL_VERSION,
          pid: process.pid,
          retained,
          codexVersion: codex.identity?.version ?? "unknown",
          status: "runner_ready",
        })}\n`,
      );
      await shutdownSignal;
      await server.close();
    } catch (error) {
      try {
        if (server) {
          await server.close();
        } else {
          const stopped = await codex.stop();
          const retained = existsSync(instance.manifestPath);
          if (!stopped || retained) process.exitCode = 2;
          else if (shutdownRequested) return;
        }
      } catch {
        process.exitCode = 2;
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
