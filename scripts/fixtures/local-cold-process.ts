import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { finished } from "node:stream/promises";
import { safeEnvironment } from "../../apps/runner/src/codex/app-server.js";
import { connect, type Probe } from "./delegation-runner.js";
import {
  ColdFailure,
  isColdFrame,
  type ColdCounts,
  type ColdFrame,
  type ColdMode,
  type ColdStage,
  type ColdReason,
} from "./local-cold-contract.js";
import type { localColdProject } from "./local-cold-project.js";
import { waitRestartExit } from "./native-restart-signal.js";
import { ProbeWait } from "./probe-wait.js";

type Project = ReturnType<typeof localColdProject>;
const deadline = async <T>(promise: Promise<T>, ms: number) => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ColdFailure("timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
async function observeNativeExit(pid: number) {
  const until = performance.now() + 3000;
  do {
    try {
      process.kill(process.platform === "win32" ? pid : -pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  } while (performance.now() < until);
  return false;
}
export async function withLocalColdRunner(
  project: Project,
  stage: ColdStage,
  mode: ColdMode,
  pids: Set<number>,
  run: (probe: Probe, snapshot: () => Promise<ColdCounts>) => Promise<void>,
  expectedDigest?: string,
) {
  const crash = project.scenario === "f1" && stage === "resume";
  const proc = project.plan(stage, "runner_process", "probe:local-cold-runner");
  const child = fork(
    new URL("./local-cold-runner.ts", import.meta.url),
    [
      project.id,
      stage,
      mode,
      project.scenario,
      ...(expectedDigest ? [expectedDigest] : []),
    ],
    {
      execArgv: ["--disable-warning=ExperimentalWarning", "--import", "tsx"],
      env: mode === "real" ? safeEnvironment() : {},
      silent: true,
      timeout: mode === "real" ? 130000 : 20000,
    },
  );
  const signal = new ProbeWait();
  const frames: ColdFrame[] = [];
  let firstFailure: ColdReason | undefined;
  let rejectFatal!: (error: ColdFailure) => void;
  const fatal = new Promise<never>((_, reject) => {
    rejectFatal = reject;
  });
  void fatal.catch(() => {});
  let exited = false,
    output = false;
  const exit = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve) => {
    child.once("exit", (code, kind) => {
      exited = true;
      rejectFatal(new ColdFailure("child_exit"));
      signal.notify();
      resolve({ code, signal: kind });
    });
    child.once("error", () => {
      exited = true;
      rejectFatal(new ColdFailure("child_exit"));
      signal.notify();
      resolve({ code: null, signal: null });
    });
  });
  const pipes = [child.stdout!, child.stderr!].map((stream) => {
    stream.on("data", () => {
      output = true;
    });
    const done = finished(stream, { cleanup: true });
    void done.catch(() => {});
    return done;
  });
  let stoppedReceived = false;
  child.on("message", (value: unknown) => {
    if (stoppedReceived || !isColdFrame(value) || frames.length >= 16) {
      firstFailure ??= "protocol";
      rejectFatal(new ColdFailure("protocol"));
      signal.notify();
      return;
    }
    stoppedReceived = value.type === "stopped" || value.type === "crashing";
    frames.push(value);
    if (value.type === "failure") {
      firstFailure ??= value.reason;
      rejectFatal(new ColdFailure(value.reason));
    }
    signal.notify();
  });
  async function take<T extends ColdFrame["type"]>(type: T, ms = 10000) {
    await signal.until(
      () => {
        if (frames.some((f) => f.type === type)) return true;
        if (type !== "stopped" && firstFailure)
          throw new ColdFailure(firstFailure);
        if (exited) throw new ColdFailure("child_exit");
        return false;
      },
      ms,
      "events",
    );
    const index = frames.findIndex((f) => f.type === type);
    return frames.splice(index, 1)[0] as Extract<ColdFrame, { type: T }>;
  }
  let probe: Probe | undefined, client: string | undefined;
  let ready: Extract<ColdFrame, { type: "ready" }> | undefined;
  let finalCounts: ColdCounts | undefined;
  let primaryError: unknown;
  let cleanupFailed = false;
  let snapshotId = 0;
  async function snapshot() {
    assert(child.connected && snapshotId < 8);
    const id = snapshotId++;
    child.send({ version: 1, type: "snapshot", id });
    const frame = await Promise.race([take("snapshot"), fatal]);
    assert.equal(frame.id, id);
    return frame.counts;
  }
  try {
    assert(child.pid && !pids.has(child.pid));
    pids.add(child.pid);
    project.update(proc, {
      status: "created",
      expectedIdentity: { pid: child.pid, parentPid: process.pid },
    });
    ready = await Promise.race([take("ready"), fatal]);
    assert(!pids.has(ready.nativePid));
    pids.add(ready.nativePid);
    client = project.plan(
      `${stage}-client`,
      "websocket_client",
      `ws://127.0.0.1:${ready.port}/ws`,
    );
    probe = connect({
      port: ready.port,
      token: ready.token,
      host: "127.0.0.1",
      close: async () => {},
    });
    await Promise.race([probe.ready(), fatal]);
    project.update(client, {
      status: "created",
      expectedIdentity: { port: ready.port, pid: process.pid },
    });
    await Promise.race([run(probe, snapshot), fatal]);
  } catch (error) {
    primaryError = error;
  } finally {
    try {
      const crashing =
        crash && !primaryError && !firstFailure && child.connected;
      if (crashing) {
        child.send({ version: 1, type: "crash" });
        finalCounts = (await take("crashing", 5000)).counts;
      }
      try {
        await probe?.close();
      } finally {
        if (client) project.update(client, { status: "removed" });
        if (!crashing && child.connected)
          child.send({ version: 1, type: "stop" });
      }
      if (!crashing) {
        const stopped = await take("stopped", 12000);
        finalCounts = stopped.counts;
        firstFailure ??= stopped.failure ?? undefined;
      }
      const result = await deadline(exit, 8000);
      await deadline(Promise.all(pipes), 3000);
      if (frames.length) firstFailure ??= "protocol";
      assert(
        (crashing
          ? result.signal === "SIGKILL" && result.code === null
          : result.code === 0 && result.signal === null) &&
          !output &&
          ready,
      );
      const nativePid = ready.nativePid;
      if (crashing) assert(await waitRestartExit(nativePid, 12000));
      assert.throws(
        () =>
          process.kill(
            process.platform === "win32" ? nativePid : -nativePid,
            0,
          ),
        { code: "ESRCH" },
      );
      assert(
        crashing ===
          existsSync(
            join(project.workspace, ".corax/dev", `dev-local-${stage}`),
          ),
      );
      await assert.rejects(
        fetch(`http://127.0.0.1:${ready.port}/health`, {
          signal: AbortSignal.timeout(1000),
        }),
        (error: unknown) =>
          error instanceof TypeError &&
          (error.cause as NodeJS.ErrnoException)?.code === "ECONNREFUSED",
      );
      project.update(proc, { status: crashing ? "failed" : "removed" });
      console.log(
        "local cold",
        mode,
        project.scenario,
        stage,
        crashing
          ? "Runner crash and native EOF exit verified"
          : "shutdown verified",
      );
    } catch {
      cleanupFailed = true;
      if (!exited) {
        child.kill("SIGTERM");
        try {
          await deadline(exit, 8000);
        } catch {
          child.kill("SIGKILL");
          try {
            await deadline(exit, 3000);
          } catch {
            /* Keep the registered Runner receipt. */
          }
        }
      }
      try {
        await deadline(Promise.all(pipes), 3000);
      } catch {
        /* Retain incomplete transport evidence. */
      }
      project.update(proc, { status: "failed" });
      if (ready) await observeNativeExit(ready.nativePid);
      console.error(
        "local cold",
        mode,
        stage,
        "cleanup incomplete, receipts retained",
      );
    }
  }
  if (primaryError) throw primaryError;
  if (cleanupFailed) throw new ColdFailure("cleanup");
  if (firstFailure) throw new ColdFailure(firstFailure);
  assert(finalCounts);
  return finalCounts;
}
