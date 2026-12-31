import {
  retainedCrash,
  verifyReconnectHistory,
  verifyToolReconnectHistory,
} from "./fixtures/desktop-reconnect.js";
import {
  exerciseRevision,
  pairedRecoveryRoot,
} from "./fixtures/paired-recovery.js";
import { exercisePaired, type PairLeg } from "./fixtures/paired-desktop.js";
import {
  projectWindow,
  verifyProjectHistory,
} from "./fixtures/project-window.js";
import {
  newSeed,
  windowMode,
  windowContract,
  type F1Options,
} from "./fixtures/desktop-f1-contract.js";
import { windowHistory } from "./fixtures/desktop-f1-history.js";
import { ObservationTimings } from "./observation-timings.js";
import { verifyIntervention } from "./fixtures/intervention-history.js";
import { paymentRecoveryRoot } from "./fixtures/payment-recovery.js";
import type { PaymentLeg } from "./fixtures/payment-checkpoint.js";
type ReconnectMode = "synthetic" | "real" | "tool";
import {
  exercisePayment,
  type PaymentOptions,
} from "./fixtures/payment-windows.js";
import { diagramProject } from "./fixtures/diagram-project.js";
import {
  nativePaymentCases,
  nativePaymentProject,
  type NativePaymentCase,
} from "./fixtures/native-payment.js";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { CORAX_VERSION, projectRoot } from "../apps/runner/src/config/index.js";
import config from "../src-tauri/tauri.conf.json" with { type: "json" };
import { cleanupDevInstance } from "../apps/runner/src/isolation/cleanup.js";
import { workspaceDatabasePath } from "../apps/runner/src/persistence/session-repository.js";
import {
  createDevInstance,
  registerAsset,
  updateAsset,
  retainFailure,
} from "../apps/runner/src/isolation/manifest.js";

function listening(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(1000);
    socket.once("timeout", () => {
      socket.destroy();
      reject(new Error("listener_timeout"));
    });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", (error: NodeJS.ErrnoException) =>
      error.code === "ECONNREFUSED" ? resolve(false) : reject(error),
    );
  });
}

function absent(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

function killManagedGroup(group: number): void {
  if (!Number.isInteger(group) || group < 2) return;
  try {
    process.kill(-group, "SIGKILL");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ESRCH") throw error;
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inspect(
  path: string,
  id: string,
  workspace: string,
  projects: boolean,
) {
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    !record(manifest) ||
    manifest.instanceId !== id ||
    manifest.workspace !== workspace ||
    !Array.isArray(manifest.assets)
  )
    return;
  if (
    projects &&
    !manifest.assets.some(
      (a: unknown) =>
        record(a) &&
        a.assetType === "sqlite_database" &&
        a.status === "created" &&
        a.owner === "user_data" &&
        a.userData === true &&
        a.locator === workspaceDatabasePath(projectRoot(), workspace),
    )
  )
    return;
  const asset = (kind: string) =>
    manifest.assets instanceof Array &&
    manifest.assets.find(
      (entry: unknown) =>
        record(entry) &&
        entry.assetType === kind &&
        entry.owner === "corax_owned" &&
        entry.status === "created",
    );
  const codex: unknown = asset("process")?.expectedIdentity;
  const listener: unknown = asset("loopback_listener")?.expectedIdentity;
  if (
    !record(codex) ||
    !record(listener) ||
    !asset("ephemeral_token") ||
    listener.host !== "127.0.0.1" ||
    listener.port !== 4310 ||
    typeof codex.pid !== "number" ||
    codex.pid < 2 ||
    codex.pid !== codex.processGroupId ||
    typeof listener.pid !== "number" ||
    listener.pid < 2 ||
    listener.pid !== codex.parentPid
  )
    return;
  const rows = execFileSync(
    "/bin/ps",
    ["-o", "pid=,ppid=,pgid=", "-p", `${listener.pid},${codex.pid}`],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .map((row) => row.trim().split(/\s+/).map(Number));
  const runner = rows.find(([pid]) => pid === listener.pid);
  if (
    !runner ||
    runner[2] !== listener.pid ||
    !rows.some(
      ([pid, parent, group]) =>
        pid === codex.pid && parent === listener.pid && group === pid,
    )
  )
    return;
  return {
    desktop: runner[1],
    runner: listener.pid,
    codex: codex.pid,
    group: codex.pid,
    version:
      typeof codex.version === "string" && /^\d+\.\d+\.\d+$/.test(codex.version)
        ? codex.version
        : "unknown",
  };
}

type Observed = NonNullable<ReturnType<typeof inspect>>;
class ShutdownUnverified extends Error {}

function databaseIdentity(workspace: string) {
  const path = workspaceDatabasePath(projectRoot(), workspace);
  const file = lstatSync(path);
  if (
    !file.isFile() ||
    file.nlink !== 1 ||
    file.size === 0 ||
    realpathSync(path) !== path
  )
    throw new Error("invalid_project_database");
  return `${file.dev}:${file.ino}`;
}

function stopped(p: Observed) {
  return (
    absent(p.runner) && absent(-p.runner) && absent(p.codex) && absent(-p.group)
  );
}

function generations(
  a: string,
  b?: string,
  root = projectRoot(),
  crash = false,
) {
  const legs = (crash ? [a, a, a] : b ? [a, b, a] : [a]).map((workspace) => {
    const id = `dev-desktop-${randomUUID()}`;
    return { id, workspace, dir: join(root, ".corax/dev", id) };
  });
  const seen: Observed[] = [];
  const databases = new Map<string, string>();
  function sample() {
    const leg = legs[seen.length];
    if (!leg || !existsSync(leg.dir)) return;
    let p: Observed | undefined;
    try {
      p = inspect(
        join(leg.dir, "manifest.json"),
        leg.id,
        leg.workspace,
        !!b || crash,
      );
    } catch {
      return; // atomic updates or startup
    }
    if (!p) return;
    if (b || crash) {
      const identity = databaseIdentity(leg.workspace);
      if (
        [...databases].some(
          ([dir, id]) => (dir === leg.workspace) !== (id === identity),
        )
      )
        throw new Error("project_database_changed");
      databases.set(leg.workspace, identity);
    }
    if (
      seen.some(
        (prior, i) =>
          prior.desktop !== p.desktop ||
          !stopped(prior) ||
          (!crash && existsSync(legs[i].dir)) ||
          [prior.runner, prior.codex].some(
            (pid) => pid === p.runner || pid === p.codex,
          ),
      )
    )
      throw new Error("project_overlap");
    seen.push(p);
    return p;
  }
  return {
    env: {
      CORAX_SMOKE_INSTANCE: legs[0].id,
      ...((b || crash) && {
        CORAX_PROJECT_B: b ?? "",
        CORAX_PROJECT_SECOND: legs[1].id,
        CORAX_PROJECT_RETURN: legs[2].id,
      }),
    },
    sample,
    gone: () =>
      seen.length === legs.length &&
      seen.every((p) => stopped(p) && absent(p.desktop)),
    removed: () =>
      legs.every((leg, i) =>
        crash && i < 2
          ? !!seen[i] &&
            retainedCrash(
              leg.dir,
              leg.id,
              leg.workspace,
              seen[i].runner,
              seen[i].codex,
            )
          : !existsSync(leg.dir),
      ),
    retained: () =>
      crash
        ? databases.size === 1 && databases.get(a) === databaseIdentity(a)
        : !b ||
          (databases.size === 2 &&
            [...databases].every(([dir, id]) => databaseIdentity(dir) === id)),
  };
}

async function runWindow(
  workspace: string,
  scenario:
    | PairLeg
    | "cold"
    | "restart"
    | "approval"
    | NativePaymentCase
    | "expiry"
    | "observation"
    | "continuity"
    | "history"
    | "local-history"
    | "intervention"
    | "delegation-fixture"
    | "native-delegation"
    | "projects"
    | "runner-reconnect"
    | "runner-tool-reconnect"
    | "f1-window"
    | "f1-reopen"
    | "diagram"
    | "payment"
    | "payment-replay",
  fixture?: { stage(name: string): void; exported?(name: string): void },
  options?:
    | F1Options
    | { other: string }
    | { reconnect: ReconnectMode; seed: string }
    | { localHistoryOnly: true }
    | { settingsOnly: true }
    | PaymentOptions
    | { paired?: { checkpoint: string; hash: string }; retry: boolean },
): Promise<void> {
  if ((await listening(4173)) || (await listening(4310)))
    throw new Error("ports_busy");
  const other = options && "other" in options ? options.other : undefined;
  const reconnectMode =
    options && "reconnect" in options ? options.reconnect : undefined;
  const reconnectSeed = options && "seed" in options ? options.seed : undefined;
  const original =
    options && "original" in options ? options.original : undefined;
  const leg: PaymentLeg =
    options && "payment" in options ? options.payment : "live";
  const f1 = options && "f1" in options ? options : undefined;
  if (
    (scenario === "f1-window" || scenario === "f1-reopen") !== !!f1 ||
    (scenario === "f1-reopen") !== !!f1?.checkpoint
  )
    throw Error("invalid_f1_options");
  if (
    (scenario === "projects" || scenario === "f1-window") !== !!other ||
    workspace === other
  )
    throw new Error("invalid_projects");
  const processes = generations(
    workspace,
    other,
    scenario === "paired-restore"
      ? pairedRecoveryRoot(workspace)
      : scenario === "payment-replay" && !original
        ? paymentRecoveryRoot(workspace)
        : projectRoot(),
    scenario === "runner-reconnect",
  );
  // A covered WebView can suspend timers even while the native watchdog runs.
  const smokeConfig = JSON.stringify({
    app: {
      windows: config.app.windows.map((window) => ({
        ...window,
        backgroundThrottling: "disabled",
        alwaysOnTop: true,
      })),
    },
  });
  const child = spawn(
    "npm",
    [
      "run",
      "tauri:dev",
      "--",
      "--no-watch",
      "--config",
      smokeConfig,
      "--features",
      "desktop-smoke",
    ],
    {
      cwd: projectRoot(),
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        CORAX_WORKSPACE: workspace,
        CORAX_SMOKE_CASE: scenario,
        CORAX_F1_MODE: f1?.f1 ?? "",
        CORAX_F1_SEED: f1?.seed ?? "",
        CORAX_F1_CHECKPOINT: f1?.checkpoint ?? "",
        CORAX_RECONNECT_MODE: reconnectMode ?? "synthetic",
        CORAX_RECONNECT_SEED: reconnectSeed ?? "",
        CORAX_PAIR_RETRY:
          options && "retry" in options && options.retry ? "1" : "0",
        CORAX_PAIR_CHECKPOINT:
          options && "paired" in options && options.paired
            ? options.paired.checkpoint
            : "",
        CORAX_PAIR_HASH:
          options && "paired" in options && options.paired
            ? options.paired.hash
            : "",
        CORAX_LOCAL_HISTORY_ONLY:
          options && "localHistoryOnly" in options ? "1" : "",
        CORAX_SETTINGS_ONLY: options && "settingsOnly" in options ? "1" : "",
        CORAX_PAYMENT_REPLAY: original ?? "backup",
        CORAX_PAYMENT_LEG: leg,
        CORAX_PAYMENT_CHECKPOINT:
          options && "checkpoint" in options ? options.checkpoint : "",
        VITE_CORAX_WINDOW_TEST: "1",
        ...processes.env,
      },
    },
  );
  let passed = false;
  let failed = false;
  const rpc: string[] = [];
  const closed = new Promise<number | null>((resolve, reject) => {
    child.once("close", resolve);
    child.once("error", reject);
  });
  const timings =
    scenario === "observation" ? new ObservationTimings() : undefined;
  const output = (line: string) => {
    if (line.startsWith("CORAX_F1_NATIVE_STDERR")) console.log(line);
    if (line.startsWith("CORAX_F1_DIAGNOSTIC ")) console.log(line);
    if (
      scenario === "runner-tool-reconnect" &&
      line.startsWith("CORAX_RECONNECT_TOOL_FAILURE")
    )
      console.log(line);
    if (
      scenario === "runner-reconnect" &&
      /^CORAX_RECONNECT_RPC (seed|resume|reopen)$/.test(line)
    ) {
      rpc.push(line.split(" ")[1]);
    }
    if (
      scenario === "runner-tool-reconnect" &&
      /^CORAX_RECONNECT_RPC (tool-start|tool-complete|reopen)$/.test(line)
    ) {
      rpc.push(line.split(" ")[1]);
    }
    if (
      f1 &&
      (line === "CORAX_F1_START" ||
        /^CORAX_F1_TOOL (start|complete)$/.test(line) ||
        /^CORAX_F1_RPC (first|second|return|reopen) [013]$/.test(line))
    ) {
      rpc.push(line);
      console.log(line);
    }
    if (
      scenario.startsWith("paired-") &&
      line === `CORAX_PAIRED_RPC ${scenario}`
    ) {
      rpc.push(line);
      console.log(line);
    }
    if (
      (scenario === "payment" || scenario === "payment-replay") &&
      /^CORAX_PAYMENT_RPC \d+$/.test(line)
    ) {
      rpc.push(line);
      console.log(line);
    }
    if (
      (scenario === "intervention" || scenario === "delegation-fixture") &&
      line === "CORAX_INTERVENTION_RPC verified"
    ) {
      rpc.push("verified");
      console.log(line);
    }
    if (
      (scenario === "projects" && line === "CORAX_PROJECT_RETURN_START") ||
      (leg === "after" && line === "CORAX_PAYMENT_RETURN_START")
    ) {
      rpc.push("start");
      console.log(line);
    }
    if (
      scenario === "projects" &&
      /^CORAX_PROJECT_RPC (first|second|return) \d+$/.test(line)
    ) {
      rpc.push(line.slice("CORAX_PROJECT_RPC ".length));
      console.log(line);
    }
    if (
      (scenario === "payment" || scenario === "paired-revise") &&
      line.startsWith("CORAX_PAYMENT_EXPORT ")
    ) {
      const name =
        /^CORAX_PAYMENT_EXPORT (report-[a-f0-9-]{36}\.(?:mmd|svg))$/.exec(
          line,
        )?.[1];
      if (!name || !fixture?.exported) failed = true;
      else fixture.exported(name);
    }
    timings?.accept(line);
    if (
      (scenario === "local-history" || scenario === "projects") &&
      line === "CORAX_WINDOW_START waiting_for_app"
    )
      console.log(scenario, "waiting_for_app");
    if (timings && /^CORAX_VISIBLE (99|199|299|399)$/.test(line))
      console.log(scenario, "visible", Number(line.split(" ")[1]) + 1, "/ 400");
    const reason = /^CORAX_WINDOW_REASON (.+)$/.exec(line)?.[1];
    if (reason) console.log(scenario, "reason", reason);
    const stage =
      /^CORAX_WINDOW (ready|monitor|minimum|width320|width768|width1440|first|second|stopping|approval|command_approval|followup_decline|followup_cancel|followup_expire|expired|restart|handoff|panels|sources|preferences|passed|failed|close_failed)$/.exec(
        line,
      )?.[1];
    if (stage) {
      if (
        scenario === "runner-reconnect" &&
        ["restart", "handoff"].includes(stage)
      )
        rpc.push(stage);
      if (
        scenario === "runner-tool-reconnect" &&
        ["first", "restart"].includes(stage)
      )
        rpc.push(stage);
      if (f1 && ["restart", "handoff", "stopping"].includes(stage))
        rpc.push(stage);
      if (leg === "after" && ["handoff", "first"].includes(stage))
        rpc.push(stage);
      if (scenario === "projects" && ["restart", "handoff"].includes(stage))
        rpc.push(stage);
      console.log(scenario, stage);
      if (fixture && !failed && !stage.endsWith("failed")) {
        try {
          fixture.stage(stage);
        } catch {
          failed = true;
          console.error(scenario, "fixture mismatch");
        }
      }
      if (stage === "passed") passed = true;
      if (stage.endsWith("failed")) failed = true;
    }
    if (
      line === "Corax Runner exited without confirming clean shutdown" ||
      line === "Corax dev-isolated runner error: f1_failed" ||
      line === "Could not verify Corax Runner exit"
    ) {
      failed = true;
      console.error(
        "CORAX_F1_PROCESS_DIAGNOSTIC " +
          JSON.stringify({
            version: 1,
            kind:
              line === "Corax Runner exited without confirming clean shutdown"
                ? "runner_unconfirmed_shutdown"
                : line === "Corax dev-isolated runner error: f1_failed"
                  ? "runner_failed"
                  : "runner_exit_unverified",
          }),
      );
    }
  };
  for (const input of [child.stdout, child.stderr])
    createInterface({ input }).on("line", output);
  const timer = setInterval(() => {
    try {
      const observed = processes.sample();
      if (observed) console.log(scenario, "created", observed);
    } catch {
      failed = true;
    }
  }, 100);
  let hardLimit: NodeJS.Timeout | undefined;
  let shutdownTimedOut = false;
  const cancel = (): void => {
    if (hardLimit) return;
    failed = true;
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGINT");
    hardLimit = setTimeout(() => {
      shutdownTimedOut = true;
      // The desktop child normally asks the supervised Runner to stop its
      // Codex child. If that path is hung, terminate only process groups
      // whose identity was just verified from this probe's manifest. Never
      // fall back to names, ports, or an unverified PID.
      try {
        const observed = processes.sample();
        if (observed) {
          killManagedGroup(observed.group);
          killManagedGroup(observed.runner);
        }
      } catch {
        // Preserve the failure scene for the independent verifier.
      }
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      console.error("Desktop shutdown unverified; retaining probe manifest");
    }, 15_000);
  };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  const watchdog = setTimeout(
    cancel,
    scenario === "f1-window"
      ? 400_000
      : scenario === "native-followup"
        ? 870_000
        : scenario === "native-delegation"
          ? 460_000
          : scenario === "expiry" || scenario === "native-expiry"
            ? 540_000
            : 240_000,
  );
  const exit = await closed
    .catch(() => {
      throw new ShutdownUnverified();
    })
    .finally(() => {
      process.off("SIGINT", cancel);
      process.off("SIGTERM", cancel);
      clearInterval(timer);
      clearTimeout(watchdog);
      clearTimeout(hardLimit);
    });
  if (shutdownTimedOut) throw new ShutdownUnverified();
  const busy = () =>
    Promise.all([listening(4173), listening(4310)]).then(
      (ports) => ports.some(Boolean),
      () => true,
    );
  for (let n = 0; n < 40 && (await busy()); n++) await delay(100);
  const gone = processes.gone();
  const removed = processes.removed();
  const portsClosed = !(await busy());
  console.log(scenario, {
    exit,
    gone,
    portsClosed,
    ...(scenario === "runner-reconnect"
      ? { crashReceiptsRetainedAndFinalRemoved: removed }
      : { removed }),
  });
  if (
    scenario === "runner-reconnect" &&
    rpc.join() !== "seed,restart,resume,handoff,reopen"
  )
    failed = true;
  if (
    scenario === "runner-tool-reconnect" &&
    rpc.join() !== "tool-start,first,tool-complete,restart,reopen"
  )
    failed = true;
  if (!gone || !removed || !portsClosed) throw new ShutdownUnverified();
  if (!processes.retained()) throw new Error("project_database_missing");
  if (other) console.log("projects databases_retained 2");
  if (timings && passed) timings.verify();
  if (
    (scenario === "intervention" || scenario === "delegation-fixture") &&
    rpc.join() !== "verified"
  )
    failed = true;
  if (scenario === "payment-replay" && rpc.join() !== "CORAX_PAYMENT_RPC 0")
    failed = true;
  if (
    scenario === "payment" &&
    rpc.join() !==
      (leg === "after"
        ? "handoff,start,first,CORAX_PAYMENT_RPC 2"
        : `CORAX_PAYMENT_RPC ${leg === "live" ? 3 : 2}`)
  )
    failed = true;
  if (
    scenario === "projects" &&
    rpc.join() !== "first 15,second 2,restart,start,handoff,start,return 4"
  )
    failed = true;
  if (
    scenario.startsWith("paired-") &&
    rpc.join() !== `CORAX_PAIRED_RPC ${scenario}`
  )
    failed = true;
  if (
    f1 &&
    rpc.join() !==
      (scenario === "f1-window"
        ? "CORAX_F1_RPC first 3,CORAX_F1_RPC second 1,restart,CORAX_F1_RPC return 0"
        : "handoff,CORAX_F1_START,CORAX_F1_TOOL start,stopping,CORAX_F1_TOOL complete,restart,CORAX_F1_RPC reopen 1")
  ) {
    failed = true;
    const expectedReceipt =
      scenario === "f1-window"
        ? "CORAX_F1_RPC return 0"
        : "CORAX_F1_RPC reopen 1";
    if (passed && !rpc.includes(expectedReceipt))
      console.error(
        "CORAX_F1_OUTER_DIAGNOSTIC " +
          JSON.stringify({
            version: 1,
            scenario,
            phase: "passed_without_runner_receipt",
            receiptSeen: false,
            observedMarkers: rpc,
          }),
      );
  }
  if (exit !== 0 || !passed || failed) throw new Error("desktop_smoke_failed");
}

async function main(): Promise<void> {
  if (process.platform !== "darwin") throw new Error("macos_required");
  const args = process.argv.slice(2);
  const mode = windowMode(args);
  if (mode) {
    const seed = newSeed();
    const c = windowContract(seed);
    console.log("F1 desktop", mode);
    return withWorkspace(async (workspace, receipt) =>
      withWorkspace(async (other) => {
        await runWindow(workspace, "f1-window", projectWindow(receipt), {
          other,
          f1: mode,
          seed,
        });
        const a = windowHistory(workspace, c, "A"),
          b = windowHistory(other, c, "B");
        if (
          a.sessionId === b.sessionId ||
          a.threadId === b.threadId ||
          a.owners !== 2 ||
          b.owners !== 1
        )
          throw Error("f1_scope");
        console.log("F1 desktop closed", {
          a: a.events,
          b: b.events,
          checkpoints: {
            a: { eventCount: a.eventCount, checkpoint: a.checkpoint },
            b: { eventCount: b.eventCount, checkpoint: b.checkpoint },
          },
        });
        await runWindow(workspace, "f1-reopen", undefined, {
          f1: mode,
          seed,
          checkpoint: a.checkpoint,
        });
        const final = windowHistory(workspace, c, "continued", a);
        if (
          final.prefix !== a.checkpoint ||
          final.owners !== 3 ||
          final.sessionId !== a.sessionId ||
          final.threadId !== a.threadId ||
          new Set([...b.carriers, ...final.carriers]).size !== 3 ||
          windowHistory(other, c, "B").checkpoint !== b.checkpoint
        )
          throw Error("f1_replay");
        console.log(`F1 desktop ${mode} verified`, {
          events: final.events,
          eventCount: final.eventCount,
          other: b.events,
          turns: 5,
          carriers: 3,
          nativeHistory: 0,
          realCodex: mode === "real",
        });
      }),
    );
  }
  const nativeCase = nativePaymentCases.find((name) => args[0] === `--${name}`);
  if (
    args.length > 1 ||
    (args.length === 1 &&
      !nativeCase &&
      ![
        "--expiry",
        "--runner-reconnect",
        "--runner-reconnect-real",
        "--runner-tool-reconnect",
        "--paired-fixture",
        "--paired-followup",
        "--paired-recovery",
        "--paired-retry-recovery",
        "--paired-intervention",
        "--observation",
        "--continuity",
        "--history",
        "--approval",
        "--local-history",
        "--local-history-ui",
        "--settings-ui",
        "--intervention",
        "--delegation-fixture",
        "--native-delegation",
        "--projects",
        "--diagram",
        "--payment",
        "--payment-resume",
      ].includes(args[0]))
  )
    throw new Error("invalid_smoke_scenario");
  await withWorkspace(async (workspace, receipt) => {
    if (nativeCase) {
      const fixture = nativePaymentProject(receipt);
      await runWindow(workspace, nativeCase, fixture);
      fixture.verify(
        ["native-payment", "native-followup", "native-report"].includes(
          nativeCase,
        ),
      );
    } else if (
      args[0] === "--paired-fixture" ||
      args[0] === "--paired-followup" ||
      args[0] === "--paired-recovery" ||
      args[0] === "--paired-retry-recovery"
    ) {
      const retry = args[0] === "--paired-retry-recovery";
      const returned = await exercisePaired(
        workspace,
        receipt,
        (leg, paired) =>
          runWindow(workspace, leg, undefined, { paired, retry }),
        args[0] !== "--paired-fixture",
        retry,
      );
      if ((retry || args[0] === "--paired-recovery") && returned) {
        await exerciseRevision(workspace, returned, (leg, paired, fixture) =>
          runWindow(workspace, leg, fixture, { paired, retry }),
        );
      }
    } else if (
      args[0] === "--runner-reconnect" ||
      args[0] === "--runner-reconnect-real"
    ) {
      const mode: ReconnectMode =
        args[0] === "--runner-reconnect-real" ? "real" : "synthetic";
      const seed = mode === "real" ? newSeed() : "";
      await runWindow(workspace, "runner-reconnect", projectWindow(receipt), {
        reconnect: mode,
        seed,
      });
      verifyReconnectHistory(workspace, mode);
    } else if (args[0] === "--runner-tool-reconnect") {
      await runWindow(
        workspace,
        "runner-tool-reconnect",
        projectWindow(receipt),
        {
          reconnect: "tool",
          seed: "",
        },
      );
      verifyToolReconnectHistory(workspace);
    } else if (args[0] === "--paired-intervention") {
      await runWindow(workspace, "paired-intervention");
    } else if (args[0] === "--approval") {
      receipt.instance = seedApprovalWorkspace(receipt.instance, workspace);
      await runWindow(workspace, "approval");
      receipt.instance = verifyAndRemoveApprovalWorkspace(
        receipt.instance,
        workspace,
      );
      console.log("approval existing_file_test passed");
    } else if (args[0] === "--projects") {
      await withWorkspace(async (other) => {
        await runWindow(workspace, "projects", projectWindow(receipt), {
          other,
        });
        verifyProjectHistory(workspace, "A");
        verifyProjectHistory(other, "B");
      });
    } else if (
      args[0] === "--delegation-fixture" ||
      args[0] === "--native-delegation"
    ) {
      const native = args[0] === "--native-delegation";
      await runWindow(
        workspace,
        native ? "native-delegation" : "delegation-fixture",
      );
      verifyIntervention(workspace, native ? "native" : "fixture");
    } else if (args[0] === "--intervention") {
      await runWindow(workspace, "intervention");
      verifyIntervention(workspace);
    } else if (args[0] === "--observation")
      await runWindow(workspace, "observation");
    else if (args[0] === "--continuity")
      await runWindow(workspace, "continuity");
    else if (args[0] === "--local-history")
      await runWindow(workspace, "local-history");
    else if (args[0] === "--settings-ui")
      await runWindow(workspace, "local-history", undefined, {
        settingsOnly: true,
      });
    else if (args[0] === "--local-history-ui")
      await runWindow(workspace, "local-history", undefined, {
        localHistoryOnly: true,
      });
    else if (args[0] === "--history") await runWindow(workspace, "history");
    else if (args[0] === "--payment" || args[0] === "--payment-resume") {
      await exercisePayment(
        workspace,
        receipt,
        args[0] === "--payment-resume",
        runWindow,
        (error) => error instanceof ShutdownUnverified,
      );
    } else if (args[0] === "--diagram") {
      const fixture = diagramProject(receipt.instance);
      try {
        await runWindow(workspace, "diagram", fixture);
      } finally {
        receipt.instance = fixture.close();
      }
    } else if (args[0] === "--expiry") await runWindow(workspace, "expiry");
    else {
      await runWindow(workspace, "cold");
      await runWindow(workspace, "restart");
    }
  });
  if (args[0] === "--projects") console.log("projects workspaces_retained 2");
}

const approvalTargetName = "target.txt";
const approvalCheckName = "check.mjs";
const approvalResultName = "command-result.txt";
const approvalTargetBefore = "before\n";
const approvalTargetAfter = "approved\n";
const approvalResultBefore = "pending\n";
const approvalResultAfter = "CORAX_APPROVAL_COMMAND_PASSED";
const approvalCheckSource = `import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const target = fileURLToPath(new URL("./target.txt", import.meta.url));
if (readFileSync(target, "utf8") !== "approved\\n") {
  console.error("F2_APPROVAL_TEST_FAILED");
  process.exitCode = 1;
} else {
  console.log("F2_APPROVAL_TEST_PASSED");
}
`;

function seedApprovalWorkspace(
  instance: ReturnType<typeof createDevInstance>,
  workspace: string,
) {
  let current = instance;
  for (const [name, content] of [
    [approvalTargetName, approvalTargetBefore],
    [approvalCheckName, approvalCheckSource],
    [approvalResultName, approvalResultBefore],
  ]) {
    const path = join(workspace, name);
    const assetId = `${instance.manifest.instanceId}:${name}`;
    current = registerAsset(current, {
      assetId,
      assetType: "temporary_file",
      scope: "workspace",
      locator: path,
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: assetId,
      dependencies: [`${instance.manifest.instanceId}:workspace`],
      cleanupPolicy: "remove_after_identity_and_content_check",
      userData: false,
      secretBearing: false,
      status: "planned",
    });
    writeFileSync(path, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
    const file = lstatSync(path);
    if (
      !file.isFile() ||
      file.isSymbolicLink() ||
      file.nlink !== 1 ||
      realpathSync(path) !== path
    )
      throw new Error("approval_fixture_identity_invalid");
    current = updateAsset(current, assetId, {
      status: "created",
      expectedIdentity: { device: file.dev, inode: file.ino },
    });
  }
  return current;
}

function verifyAndRemoveApprovalWorkspace(
  instance: ReturnType<typeof createDevInstance>,
  workspace: string,
) {
  const expectedFiles = [
    [approvalTargetName, approvalTargetAfter],
    [approvalCheckName, approvalCheckSource],
    [approvalResultName, approvalResultAfter],
  ] as const;
  if (
    readdirSync(workspace).some(
      (name) =>
        name !== ".corax" && !expectedFiles.some(([file]) => file === name),
    )
  )
    throw new Error("approval_fixture_unregistered_output");

  for (const [name, content] of expectedFiles) {
    const path = join(workspace, name);
    const assetId = `${instance.manifest.instanceId}:${name}`;
    const asset = instance.manifest.assets.find(
      (item) => item.assetId === assetId,
    );
    const file = lstatSync(path);
    if (
      !asset ||
      asset.status !== "created" ||
      asset.locator !== path ||
      asset.expectedIdentity?.device !== file.dev ||
      asset.expectedIdentity?.inode !== file.ino ||
      !file.isFile() ||
      file.isSymbolicLink() ||
      file.nlink !== 1 ||
      realpathSync(path) !== path ||
      readFileSync(path, "utf8") !== content
    )
      throw new Error("approval_fixture_result_mismatch");
  }

  const output = execFileSync(
    process.execPath,
    [join(workspace, approvalCheckName)],
    {
      cwd: workspace,
      encoding: "utf8",
      timeout: 5000,
    },
  );
  if (output.trim() !== "F2_APPROVAL_TEST_PASSED")
    throw new Error("approval_fixture_test_failed");

  let current = instance;
  for (const [name] of expectedFiles) {
    const path = join(workspace, name);
    const assetId = `${instance.manifest.instanceId}:${name}`;
    const asset = current.manifest.assets.find(
      (item) => item.assetId === assetId,
    );
    const file = lstatSync(path);
    if (
      !asset ||
      asset.expectedIdentity?.device !== file.dev ||
      asset.expectedIdentity?.inode !== file.ino ||
      !file.isFile() ||
      file.isSymbolicLink() ||
      file.nlink !== 1 ||
      realpathSync(path) !== path
    )
      throw new Error("approval_fixture_cleanup_identity_changed");
    unlinkSync(path);
    current = updateAsset(current, assetId, { status: "removed" });
  }
  return current;
}

async function withWorkspace(
  run: (
    workspace: string,
    receipt: { instance: ReturnType<typeof createDevInstance> },
  ) => Promise<void>,
) {
  const root = projectRoot();
  const id = `dev-window-probe-${randomUUID()}`;
  const workspace = join(root, ".corax/dev", id, "workspace");
  let instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: id,
  });
  const assetId = `${id}:workspace`;
  let identity: ReturnType<typeof lstatSync> | undefined;
  let failed = false;
  try {
    instance = registerAsset(instance, {
      assetId,
      assetType: "temporary_directory",
      scope: "app",
      locator: workspace,
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: assetId,
      dependencies: [`${id}:instance-dir`],
      cleanupPolicy: "remove_if_empty",
      userData: false,
      secretBearing: false,
      status: "planned",
    });
    mkdirSync(workspace, { mode: 0o700 });
    identity = lstatSync(workspace);
    if (!identity.isDirectory() || realpathSync(workspace) !== workspace)
      throw new Error("workspace_changed");
    instance = updateAsset(instance, assetId, {
      status: "created",
      expectedIdentity: { device: identity.dev, inode: identity.ino },
    });
    const receipt = { instance };
    try {
      await run(workspace, receipt);
    } finally {
      instance = receipt.instance;
    }
  } catch (error) {
    if (error instanceof ShutdownUnverified) {
      retainFailure(instance, "smoke");
      throw error;
    }
    failed = true;
  }
  try {
    if (identity) {
      const current = lstatSync(workspace);
      if (
        !current.isDirectory() ||
        realpathSync(workspace) !== workspace ||
        identity.dev !== current.dev ||
        identity.ino !== current.ino
      )
        throw new Error("workspace_changed");
      if (readdirSync(workspace).includes(".corax")) {
        const database = workspaceDatabasePath(workspace);
        const info = lstatSync(database);
        if (!info.isFile() || !info.size || realpathSync(database) !== database)
          throw new Error("project_database_missing");
        instance = updateAsset(instance, assetId, {
          assetType: "test_project",
          owner: "user_data",
          userData: true,
          cleanupPolicy: "retain_until_user_data_delete",
        });
        instance = registerAsset(instance, {
          assetId: `${id}:history`,
          assetType: "sqlite_database",
          scope: "workspace",
          locator: database,
          createdBy: `corax/${CORAX_VERSION}`,
          createdAt: new Date().toISOString(),
          owner: "user_data",
          creationIntentId: assetId,
          dependencies: [assetId],
          cleanupPolicy: "retain_until_user_data_delete_with_wal_and_shm",
          userData: true,
          secretBearing: false,
          status: "created",
        });
        console.log("workspace history_retained", id);
        if (failed) throw new Error("desktop_smoke_failed");
        return;
      }
      rmdirSync(workspace);
      instance = updateAsset(instance, assetId, { status: "removed" });
    }
    if (!cleanupDevInstance(instance).removed)
      throw new Error("probe_cleanup_failed");
  } catch (error) {
    retainFailure(instance, "smoke");
    if (error instanceof Error && error.message === "desktop_smoke_failed")
      throw error;
    throw new Error("probe_cleanup_failed", { cause: error });
  }
  if (failed) throw new Error("desktop_smoke_failed");
}

main().catch((error: unknown) => {
  console.error("Corax desktop smoke incomplete");
  if (error instanceof Error) console.error(error.message);
  process.exitCode = 1;
});
