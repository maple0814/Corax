import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import WebSocket from "ws";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import { projectRoot } from "../src/config/index.js";
import {
  sendCommand,
  waitForMessage,
  type ResultMessage,
} from "./fixtures/runner-server.js";

type RunnerReady = {
  version: 1;
  type: "ready";
  port: number;
  token: string;
  nativePid: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function takeMessage<T extends Record<string, unknown>>(
  child: ChildProcess,
  expected: string,
  timeoutMs = 10_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => finish(new Error("runner_child_timeout")),
      timeoutMs,
    );
    const onMessage = (value: unknown) => {
      if (
        !isRecord(value) ||
        value.version !== 1 ||
        typeof value.type !== "string"
      )
        return finish(new Error("runner_child_protocol"));
      if (value.type === "failure")
        return finish(new Error("runner_child_failed"));
      if (value.type === expected) finish(undefined, value as T);
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      finish(new Error(`runner_child_exited:${code}:${signal}`));
    const finish = (error?: Error, value?: T) => {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
      if (error) reject(error);
      else resolve(value!);
    };
    child.on("message", onMessage);
    child.once("exit", onExit);
  });
}

async function childExit(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null)
    return { code: child.exitCode, signal: child.signalCode };
  const [code, signal] = (await once(child, "exit")) as [
    number | null,
    NodeJS.Signals | null,
  ];
  return { code, signal };
}

function processAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

async function stopProcess(pid: number) {
  if (pid === process.pid) throw new Error("refusing_test_process_signal");
  if (processAlive(pid)) process.kill(pid, "SIGTERM");
  const deadline = Date.now() + 5_000;
  while (processAlive(pid) && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 20));
  if (processAlive(pid)) process.kill(pid, "SIGKILL");
}

async function waitForFile(path: string) {
  const deadline = Date.now() + 8_000;
  while (!existsSync(path) && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert(existsSync(path), "native fixture did not record its side effect");
}

function startRunner(
  root: string,
  workspace: string,
  capture: string,
  sideEffect: string,
  sideEffectLog: string,
  stage: "seed" | "recover",
) {
  const child = fork(
    new URL("./fixtures/approval-crash-runner.ts", import.meta.url),
    [root, workspace, capture, sideEffect, sideEffectLog, stage],
    {
      cwd: projectRoot(),
      execArgv: ["--disable-warning=ExperimentalWarning", "--import", "tsx"],
      env: {},
      silent: true,
      detached: true,
    },
  );
  child.stdout?.resume();
  child.stderr?.resume();
  return child;
}

async function connectRunner(ready: RunnerReady) {
  const socket = new WebSocket(
    `ws://127.0.0.1:${ready.port}/ws`,
    ["corax.v1", `corax.auth.${ready.token}`],
    { origin: "http://127.0.0.1:4173", handshakeTimeout: 3_000 },
  );
  const runnerReady = waitForMessage(socket, (value) => value.kind === "ready");
  await once(socket, "open");
  await runnerReady;
  return socket;
}

function approvalEvents(events: CoraxEvent[]) {
  return events.filter((event) => event.type.startsWith("approval."));
}

test(
  "a native side effect before terminal persistence recovers as unknown after Runner SIGKILL without replay",
  { skip: process.platform === "win32", timeout: 35_000 },
  async () => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "corax-approval-crash-")),
    );
    const workspace = join(root, "workspace");
    const capture = join(root, "capture.log");
    const sideEffect = join(root, "side-effect.txt");
    const sideEffectLog = join(root, "side-effect.log");
    mkdirSync(workspace, { mode: 0o700 });
    copyFileSync(
      new URL("./fixtures/codex-stdio.mjs", import.meta.url),
      join(workspace, "app-server"),
    );
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ type: "module" }),
    );

    let seed: ChildProcess | undefined;
    let recovery: ChildProcess | undefined;
    let nativePid: number | undefined;
    let socket: WebSocket | undefined;
    try {
      seed = startRunner(
        root,
        workspace,
        capture,
        sideEffect,
        sideEffectLog,
        "seed",
      );
      const seedReady = await takeMessage<RunnerReady>(seed, "ready");
      assert(
        Number.isSafeInteger(seedReady.nativePid) && seedReady.nativePid > 0,
      );
      nativePid = seedReady.nativePid;
      socket = await connectRunner(seedReady);

      const created = await sendCommand({ socket }, "create", {
        type: "session.create",
        historySource: "corax",
      });
      assert(created.ok && created.sessionId && created.threadId);
      const request = waitForMessage(
        socket,
        (value) =>
          isRecord(value.event) &&
          isCoraxEvent(value.event) &&
          value.event.type === "approval.requested",
      );
      const started = await sendCommand({ socket }, "send", {
        type: "turn.send",
        sessionId: created.sessionId,
        historySource: "corax",
        text: "create one fixture file",
      });
      assert(started.ok && started.turnId);
      const approvalFrame = await request;
      const approvalEvent = approvalFrame.event as {
        type: "approval.requested";
        payload: { approvalId: string };
      };
      const approvalId = approvalEvent.payload.approvalId;

      socket.send(
        JSON.stringify({
          version: 1,
          requestId: "accept-once",
          command: {
            type: "approval.respond",
            sessionId: created.sessionId,
            approvalId,
            decision: "accept",
          },
        }),
      );
      await waitForFile(sideEffect);
      assert.equal(
        readFileSync(sideEffect, "utf8"),
        "corax-native-fixture-sentinel\n",
      );
      assert.deepEqual(readFileSync(sideEffectLog, "utf8").trim().split("\n"), [
        "accepted",
      ]);

      const crashed = childExit(seed);
      seed.kill("SIGKILL");
      assert.deepEqual(await crashed, { code: null, signal: "SIGKILL" });
      socket.terminate();
      socket = undefined;
      await stopProcess(nativePid);

      recovery = startRunner(
        root,
        workspace,
        capture,
        sideEffect,
        sideEffectLog,
        "recover",
      );
      const recoveryReady = await takeMessage<RunnerReady>(recovery, "ready");
      assert.notEqual(recoveryReady.nativePid, nativePid);
      socket = await connectRunner(recoveryReady);
      const opened = await sendCommand({ socket }, "open", {
        type: "session.open",
        sessionId: created.sessionId,
        historySource: "corax",
      });
      assert(opened.ok);
      const replay = (await sendCommand({ socket }, "replay", {
        type: "session.replay",
        sessionId: created.sessionId,
        historySource: "corax",
        lastSeq: 0,
      })) as ResultMessage & {
        events?: CoraxEvent[];
        replayComplete?: boolean;
      };
      assert(replay.ok && replay.replayComplete && replay.events);
      assert(replay.events.every(isCoraxEvent));
      const approvals = approvalEvents(replay.events);
      assert.deepEqual(
        approvals.map((event) => event.type),
        ["approval.requested", "approval.resolved"],
      );
      const resolved = approvals[1];
      assert.equal(resolved.type, "approval.resolved");
      if (resolved.type === "approval.resolved") {
        assert.equal(resolved.payload.status, "unknown");
        assert.equal(resolved.payload.decision, undefined);
      }
      assert(!replay.events.some((event) => event.type === "turn.completed"));

      const frames = readFileSync(capture, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      assert.equal(
        frames.filter((frame) => frame.method === "turn/start").length,
        1,
      );
      assert.equal(
        frames.filter(
          (frame) =>
            frame.id === 42 &&
            !frame.method &&
            isRecord(frame.result) &&
            frame.result.decision === "accept",
        ).length,
        1,
      );
      assert.deepEqual(readFileSync(sideEffectLog, "utf8").trim().split("\n"), [
        "accepted",
      ]);

      socket.terminate();
      socket = undefined;
      const stopped = takeMessage(recovery, "stopped");
      recovery.send({ version: 1, type: "stop" });
      await stopped;
      assert.deepEqual(await childExit(recovery), { code: 0, signal: null });
      recovery = undefined;
      await stopProcess(recoveryReady.nativePid);
    } finally {
      socket?.terminate();
      if (seed && seed.exitCode === null && seed.signalCode === null) {
        seed.kill("SIGKILL");
        await childExit(seed);
      }
      if (
        recovery &&
        recovery.exitCode === null &&
        recovery.signalCode === null
      ) {
        recovery.kill("SIGKILL");
        await childExit(recovery);
      }
      if (nativePid) await stopProcess(nativePid).catch(() => undefined);
      rmSync(root, { recursive: true, force: true });
    }
  },
);
