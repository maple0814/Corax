// Only the explicit, supervised desktop-smoke probe launches this entry.
import assert from "node:assert/strict";
import { readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  CodexAppServer,
  safeEnvironment,
} from "../apps/runner/src/codex/app-server.js";
import {
  CORAX_VERSION,
  parseRunnerConfig,
} from "../apps/runner/src/config/index.js";
import { createDevInstance } from "../apps/runner/src/isolation/manifest.js";
import { startRunnerServer } from "../apps/runner/src/server/index.js";
import {
  windowContract,
  windowCounts,
  windowInputs,
  type WindowLeg,
} from "./fixtures/desktop-f1-contract.js";
import { windowHistory } from "./fixtures/desktop-f1-history.js";
import { projectProbe, verifyProjectAsset } from "./fixtures/project-probe.js";
import { observeLocalCold } from "./fixtures/local-cold-observer.js";
import type { ColdReason } from "./fixtures/local-cold-contract.js";
import { observeF1Tool } from "./fixtures/desktop-f1-tool.js";
import {
  f1DiagnosticLine,
  type F1DiagnosticPhase,
  type F1ObserverDiagnostic,
  type F1ToolDiagnostic,
} from "./fixtures/desktop-f1-diagnostics.js";

async function run() {
  const { workspace, projectRoot, instanceId } = parseRunnerConfig();
  const {
    CORAX_SMOKE_CASE: scenario,
    CORAX_F1_MODE: mode,
    CORAX_F1_SEED: seed,
    CORAX_F1_CHECKPOINT: checkpoint,
  } = process.env;
  assert(
    process.platform === "darwin" &&
      process.env.CORAX_MODE === "dev-isolated" &&
      process.argv.includes("--supervised") &&
      process.env.VITE_CORAX_WINDOW_TEST === "1",
  );
  assert(
    (scenario === "f1-window" || scenario === "f1-reopen") &&
      (mode === "real" || mode === "synthetic"),
  );
  assert(
    instanceId &&
      /^dev-desktop-[a-f0-9-]{36}$/.test(instanceId) &&
      instanceId === process.env.CORAX_SMOKE_INSTANCE &&
      basename(workspace) === "workspace" &&
      /^dev-window-probe-[a-f0-9-]{36}$/.test(basename(dirname(workspace))) &&
      dirname(dirname(workspace)) ===
        realpathSync(join(projectRoot, ".corax/dev")),
  );
  const c = windowContract(seed);
  const leg: WindowLeg =
    scenario === "f1-reopen"
      ? "reopen"
      : projectProbe(workspace, instanceId).leg;
  let history: string | undefined;
  if (leg === "reopen") {
    assert(
      workspace === process.env.CORAX_WORKSPACE &&
        checkpoint &&
        /^[a-f0-9]{64}$/.test(checkpoint),
    );
    verifyProjectAsset(workspace, true);
    const before = windowHistory(workspace, c, "A");
    assert(before.checkpoint === checkpoint && before.owners === 2);
    history = before.history;
  } else if (leg !== "return") assert(!readdirSync(workspace).length);
  const expected = windowInputs(c, leg, history);
  // `reopen` identifies the desktop leg. The local observer uses `return`
  // for a cold continuation that is allowed to send one turn. Passing
  // `reopen` here would make the observer reject thread/start and turn/start
  // before the native app-server sees them.
  const stage = leg === "first" ? "seed" : "return";
  const model = c.models[leg === "reopen" ? 1 : 0];
  let failure: ColdReason | undefined;
  const fail = (reason: ColdReason) => {
    failure ??= reason;
  };
  class Controlled extends CodexAppServer {
    protected override resolveDomain() {
      return mode === "synthetic"
        ? "codex:" + "f1".repeat(16)
        : super.resolveDomain();
    }
    override async startThread(
      ...args: Parameters<CodexAppServer["startThread"]>
    ) {
      const [cwd, temporary, threadSource] = args;
      assert(
        !failure &&
          cwd === workspace &&
          temporary === false &&
          threadSource === "user" &&
          !this.history &&
          this.identity?.version === "0.177.4",
      );
      if (leg === "reopen") console.log("CORAX_F1_START");
      return super.startThread(...args);
    }
    override async startTurn(...args: Parameters<CodexAppServer["startTurn"]>) {
      assert(!failure && !args[3]);
      observer.input(args[0], args[1], args[2]?.id, args[4]);
      const turn = await super.startTurn(...args);
      observer.accept(args[0], turn.id);
      return turn;
    }
  }
  const codex = new Controlled({
    cwd: workspace,
    nativeHistory: false,
    ...(mode === "real"
      ? { env: safeEnvironment() }
      : {
          executable: join(
            projectRoot,
            "scripts/fixtures/local-cold-native.mjs",
          ),
          env: {
            PATH: dirname(process.execPath),
            CORAX_LOCAL_COLD_MODE: "synthetic",
            CORAX_LOCAL_COLD_SCENARIO: "f1",
            CORAX_LOCAL_COLD_STAGE: leg === "reopen" ? "desktop-reopen" : stage,
            CORAX_F1_DESKTOP_FIXTURE: "1",
          },
        }),
  });
  const tool = observeF1Tool(codex, leg === "reopen", (stage) =>
    console.log("CORAX_F1_TOOL", stage),
  );
  const observer = observeLocalCold(
    codex,
    stage,
    fail,
    "f1",
    expected,
    model,
    tool.matches,
  );
  let phase: F1DiagnosticPhase = "runner_start";
  let observerDiagnostic: F1ObserverDiagnostic | undefined;
  let toolDiagnostic: F1ToolDiagnostic | undefined;
  const instance = createDevInstance({
    projectRoot,
    workspace,
    instanceId,
    coraxVersion: CORAX_VERSION,
  });
  const parent = process.ppid;
  let stop!: () => void;
  const done = new Promise<void>((resolve) => {
    stop = resolve;
  });
  const watch = setInterval(() => {
    if (parent !== process.ppid) stop();
  }, 250);
  process.stdin.once("end", stop);
  process.stdin.resume();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  codex.once("exit", stop);
  let server: Awaited<ReturnType<typeof startRunnerServer>> | undefined;
  try {
    server = await startRunnerServer({
      instance,
      workspace,
      codex,
      requestedPort: 4310,
    });
    phase = "awaiting_window_shutdown";
    await done;
    phase = "observer_snapshot";
    const result = observer.snapshot();
    observerDiagnostic = {
      requests: result.requests,
      threads: result.threads,
      turns: result.turns,
      history: result.history,
      inputs: result.inputs,
      echoes: result.echoes,
      completed: result.completed,
      interrupts: result.interrupts ?? 0,
      interrupted: result.interrupted ?? 0,
    };
    phase = "tool_verification";
    toolDiagnostic = tool.snapshot();
    tool.verify();
    phase = "observer_verification";
    const n = windowCounts[leg],
      stops = Number(leg === "first");
    if (failure) console.log("CORAX_WINDOW_REASON f1_" + failure);
    assert(
      !failure &&
        !result.history &&
        result.threads === Number(n > 0) &&
        result.turns === n &&
        result.inputs === n &&
        result.echoes === n &&
        result.interrupts === stops &&
        result.interrupted === stops &&
        result.completed === n - stops,
    );
    // Emit the leg receipt before the desktop shell requests Runner shutdown.
    // Real Codex can take longer than the shell's close window to drain its
    // app-server, which previously dropped this final marker even though the
    // F1 window and history checks had passed.
    phase = "runner_receipt";
    console.log("CORAX_F1_RPC", leg, n);
    phase = "runner_close";
    await server.close();
    phase = "codex_exit_check";
    assert(!codex.isRunning);
  } catch {
    console.log(
      f1DiagnosticLine({
        leg,
        phase,
        reason: failure ?? "assertion",
        ...(observerDiagnostic ? { observer: observerDiagnostic } : {}),
        ...(toolDiagnostic ? { tool: toolDiagnostic } : {}),
      }),
    );
    throw new Error("f1_failed");
  } finally {
    clearInterval(watch);
    await server?.close().catch(() => undefined);
    if (codex.isRunning) await codex.stop().catch(() => undefined);
    observer.close();
    tool.close();
    codex.off("exit", stop);
    process.stdin.pause();
    process.stdin.off("end", stop);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
run().catch(() => {
  console.error("Corax dev-isolated runner error: f1_failed");
  process.exitCode = 1;
});
