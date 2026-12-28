import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { finished } from "node:stream/promises";
import type { Readable } from "node:stream";
import { safeEnvironment } from "../../apps/runner/src/codex/app-server.js";
import {
  isRestartFrame,
  usesOfflineTurns,
  type RestartFrame,
  type RestartMode,
} from "./native-restart-contract.js";
import type { localColdProject } from "./local-cold-project.js";
import { ProbeWait } from "./probe-wait.js";

export function restartPipes(streams: Readable[], ms = 3000) {
  let timer: NodeJS.Timeout | undefined;
  const done = Promise.all(
    streams.map((stream) => finished(stream, { cleanup: true })),
  );
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      for (const stream of streams) stream.destroy();
      reject(new Error("restart_pipes_timeout"));
    }, ms);
  });
  return Promise.race([done, timeout]).finally(() => clearTimeout(timer));
}

export function bootRestart(
  project: ReturnType<typeof localColdProject>,
  stage: "seed" | "blocked" | "recover",
  mode: RestartMode,
) {
  const asset = project.plan(
    `restart-${stage}`,
    "runner_process",
    "probe:native-restart-runner",
  );
  const child = fork(
    new URL("./native-restart-runner.ts", import.meta.url),
    [project.id, stage, mode],
    {
      execArgv: ["--disable-warning=ExperimentalWarning", "--import", "tsx"],
      env: mode === "real" ? safeEnvironment() : {},
      silent: true,
      detached: true,
      timeout: 20000,
    },
  );
  assert(child.pid);
  project.update(asset, {
    status: "created",
    expectedIdentity: { pid: child.pid, parentPid: process.pid },
  });
  const frames: RestartFrame[] = [];
  const wait = new ProbeWait();
  let requested = false;
  let failed = false,
    output = false,
    exited = false;
  let status:
    { code: number | null; signal: NodeJS.Signals | null } | undefined;
  child.on("message", (v: unknown) => {
    if (
      !isRestartFrame(v) ||
      frames.length >= 12 ||
      v.type === "failure" ||
      (v.type === "turn-request" && frames.at(-1)?.type !== "allowed") ||
      (v.type === "input-read" &&
        (mode !== "unconfirmed" ||
          stage !== "seed" ||
          frames.at(-1)?.type !== "turn-request")) ||
      (v.type === "allowed" && !requested) ||
      ((v.type === "active" || v.type === "allowed") &&
        (!usesOfflineTurns(mode) ||
          stage === "blocked" ||
          frames.at(-1)?.type !== (v.type === "active" ? "ready" : "active")))
    )
      failed = true;
    else frames.push(v);
    wait.notify();
  });
  const streams = [child.stdout!, child.stderr!];
  for (const s of streams) {
    s.on("data", () => {
      output = true;
    });
    s.on("error", () => {
      failed = true;
    });
  }
  child.once("exit", (code, signal) => {
    exited = true;
    status = { code, signal };
    wait.notify();
  });
  child.once("error", () => {
    failed = true;
    exited = true;
    wait.notify();
  });
  return {
    pid: child.pid,
    turnRequests: () => frames.filter((f) => f.type === "turn-request").length,
    async take<T extends RestartFrame["type"]>(type: T) {
      await wait.until(
        () => {
          if (failed) throw new Error("restart_child_failed");
          if (frames.some((f) => f.type === type)) return true;
          if (exited) throw new Error("restart_child_exited");
          return false;
        },
        8000,
        "events",
      );
      return frames.find((f) => f.type === type)! as Extract<
        RestartFrame,
        { type: T }
      >;
    },
    send(type: "pause-crash" | "stop" | "allow-turn") {
      assert(child.connected);
      if (type === "allow-turn") {
        assert(!requested && frames.at(-1)?.type === "active");
        requested = true;
      }
      child.send({ version: 1, type });
    },
    async end(crashed = false) {
      await wait.until(() => exited, 10000, "events");
      await restartPipes(streams);
      assert(
        !failed &&
          !output &&
          status &&
          (crashed
            ? status.signal === "SIGKILL"
            : status.code === 0 && status.signal === null),
      );
      project.update(asset, { status: crashed ? "failed" : "removed" });
    },
    async abort() {
      if (!exited) {
        if (child.connected) child.send({ version: 1, type: "stop" });
        try {
          await wait.until(() => exited, 10000, "events");
        } catch {
          child.kill("SIGTERM");
          try {
            await wait.until(() => exited, 3000, "events");
          } catch {
            child.kill("SIGKILL");
            await wait.until(() => exited, 3000, "events");
          }
        }
      }
      await restartPipes(streams);
      project.update(asset, { status: "failed" });
    },
  };
}
