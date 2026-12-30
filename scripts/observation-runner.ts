// Fixed debug-only F1/F2/F3 entry. Never invoke an installed CLI or import user history.
import {
  checkedPairedRecovery,
  restoredPair,
  revisionEnvironment,
} from "./fixtures/paired-recovery.js";
import { pairedDesktop } from "./fixtures/paired-desktop.js";
import { pairedIntervention } from "./fixtures/paired-intervention.js";
import { HandoffProvider } from "./fixtures/handoff-provider.js";
import { paymentLeg } from "./fixtures/payment-checkpoint.js";
import {
  checkedRecoveryRoot,
  paymentRestart,
  recoveryDatabasePath,
} from "./fixtures/payment-recovery.js";
import { projectProbe } from "./fixtures/project-probe.js";
import { readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  CodexAppServer,
  type CodexNotification,
} from "../apps/runner/src/codex/app-server.js";
import {
  CORAX_VERSION,
  parseRunnerConfig,
} from "../apps/runner/src/config/index.js";
import { createDevInstance } from "../apps/runner/src/isolation/manifest.js";
import { startRunnerServer } from "../apps/runner/src/server/index.js";
import { defaultPolicy } from "@corax/protocol";
import { Providers } from "../apps/runner/src/providers/service.js";
import { SqliteStore } from "../apps/runner/src/persistence/sqlite-store.js";

class ObservationProviders extends Providers {
  override settings() {
    return { providers: [], pending: false, plan: "", exec: "" };
  }
  override policy() {
    return structuredClone(defaultPolicy);
  }
  override async command(cmd: import("@corax/protocol").ProviderCommand) {
    if (cmd.action !== "list") throw Error("unexpected_provider_command");
    return { ok: true as const, providers: this.settings() };
  }
}
class SyntheticServer extends CodexAppServer {
  protected override resolveDomain() {
    return `codex:${"f1".repeat(16)}`;
  }
}
async function run() {
  const { projectRoot, workspace, instanceId } = parseRunnerConfig();
  if (
    process.platform !== "darwin" ||
    ![
      "paired-plan",
      "paired-run",
      "paired-replay",
      "paired-followup",
      "paired-return",
      "paired-revise",
      "paired-restore",
      "paired-intervention",
      "observation",
      "continuity",
      "history",
      "local-history",
      "intervention",
      "delegation-fixture",
      "diagram",
      "payment",
      "payment-replay",
      "projects",
    ].includes(process.env.CORAX_SMOKE_CASE ?? "") ||
    !instanceId ||
    !/^dev-desktop-[a-f0-9-]{36}$/.test(instanceId) ||
    instanceId !== process.env.CORAX_SMOKE_INSTANCE ||
    basename(workspace) !== "workspace" ||
    !/^dev-window-probe-[a-f0-9-]{36}$/.test(basename(dirname(workspace))) ||
    dirname(dirname(workspace)) !==
      realpathSync(join(projectRoot, ".corax/dev"))
  )
    throw new Error("invalid_probe");
  const scenario = process.env.CORAX_SMOKE_CASE;
  const pairLeg =
    scenario === "paired-plan" ||
    scenario === "paired-run" ||
    scenario === "paired-replay" ||
    scenario === "paired-followup" ||
    scenario === "paired-return" ||
    scenario === "paired-revise" ||
    scenario === "paired-restore" ||
    scenario === "paired-intervention"
      ? scenario
      : undefined;
  const retry = process.env.CORAX_PAIR_RETRY === "1";
  if (
    (retry && (!pairLeg || pairLeg === "paired-intervention")) ||
    ![undefined, "0", "1"].includes(process.env.CORAX_PAIR_RETRY)
  )
    throw new Error("invalid_probe");
  const project =
    process.env.CORAX_SMOKE_CASE === "projects"
      ? projectProbe(workspace, instanceId)
      : undefined;
  const replay = process.env.CORAX_SMOKE_CASE === "payment-replay";
  const payment = process.env.CORAX_SMOKE_CASE === "payment";
  const leg = payment ? paymentLeg(workspace) : undefined;
  if (
    pairLeg !== "paired-run" &&
    pairLeg !== "paired-replay" &&
    pairLeg !== "paired-followup" &&
    pairLeg !== "paired-return" &&
    pairLeg !== "paired-revise" &&
    pairLeg !== "paired-restore" &&
    pairLeg !== "paired-intervention" &&
    !replay &&
    leg !== "after" &&
    project?.leg !== "return" &&
    readdirSync(workspace).length
  )
    throw new Error("invalid_probe");
  const restoring = replay && process.env.CORAX_PAYMENT_REPLAY === "backup";
  if (
    replay &&
    !restoring &&
    paymentRestart(workspace).identity !== process.env.CORAX_PAYMENT_REPLAY
  )
    throw new Error("invalid_probe");
  const recoveryRoot =
    pairLeg === "paired-restore"
      ? checkedPairedRecovery(workspace, retry)
      : restoring
        ? checkedRecoveryRoot(workspace)
        : undefined;
  const recoveryDatabase = recoveryRoot
    ? recoveryDatabasePath(recoveryRoot)
    : undefined;
  const instance = createDevInstance({
    projectRoot: recoveryRoot ?? projectRoot,
    workspace,
    instanceId,
    coraxVersion: CORAX_VERSION,
  });
  const history = process.env.CORAX_SMOKE_CASE === "history";
  const Adapter =
    pairLeg ||
    scenario === "observation" ||
    history ||
    replay ||
    project ||
    process.env.CORAX_SMOKE_CASE === "continuity" ||
    process.env.CORAX_SMOKE_CASE === "local-history" ||
    process.env.CORAX_SMOKE_CASE === "intervention" ||
    process.env.CORAX_SMOKE_CASE === "delegation-fixture" ||
    process.env.CORAX_SMOKE_CASE === "payment"
      ? SyntheticServer
      : CodexAppServer;
  const pairEnv: Record<string, string> =
    pairLeg === "paired-revise" ? revisionEnvironment(workspace, retry) : {};
  if (pairLeg === "paired-followup") {
    const { pairedCheckpoint } = await import("./fixtures/paired-desktop.js");
    const saved = pairedCheckpoint(workspace, true, false, retry);
    if (
      !saved.expectedPrompt ||
      saved.checkpoint !== process.env.CORAX_PAIR_CHECKPOINT
    )
      throw Error("invalid_probe");
    pairEnv.CORAX_PAIR_PROMPT = saved.expectedPrompt;
  }
  const codex = new Adapter({
    nativeHistory: history,
    cwd: workspace,
    executable: join(
      projectRoot,
      history
        ? "scripts/fixtures/native-history-adapter.mjs"
        : "scripts/fixtures/observation-adapter.mjs",
    ),
    env: {
      PATH: dirname(process.execPath),
      ...pairEnv,
      CORAX_SMOKE_CASE: process.env.CORAX_SMOKE_CASE!,
      ...(leg && { CORAX_PAYMENT_LEG: leg }),
      ...(project && { CORAX_PROJECT_LEG: project.leg }),
    },
  });
  if (project) codex.on("requestMethod", project.outgoing);
  const calls: string[] = [];
  const count = ({ method }: { method: string }) => {
    if (leg === "after" && method === "thread/start")
      console.log("CORAX_PAYMENT_RETURN_START");
    calls.push(method);
  };
  const intervention =
    process.env.CORAX_SMOKE_CASE === "intervention" ||
    process.env.CORAX_SMOKE_CASE === "delegation-fixture";
  const audit = !!pairLeg || intervention || payment || replay;
  if (audit) codex.on("requestMethod", count);
  let index = 0;
  codex.on("notification", ({ method, params }: CodexNotification) => {
    if (method === "coraxProbe/request") {
      if (replay)
        process.stdout.write(
          "CORAX_WINDOW_REASON replay_native_request\nCORAX_WINDOW failed\n",
        );
      project?.observe(params.method);
    }
    const stamp = process.hrtime.bigint();
    if (
      (method === "thread/tokenUsage/updated" &&
        params.turnId === `t-${params.threadId}`) ||
      ((method === "turn/started" || method === "turn/completed") &&
        /^job[0-9]+$/.test(String(params.threadId)))
    ) {
      process.stdout.write(`CORAX_DECODED ${index++} ${stamp}\n`);
    }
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
  let paired:
    | Awaited<ReturnType<typeof pairedDesktop>>
    | Awaited<ReturnType<typeof pairedIntervention>>
    | undefined;
  try {
    paired =
      pairLeg === "paired-restore" && recoveryDatabase
        ? restoredPair(recoveryDatabase)
        : pairLeg === "paired-intervention"
          ? await pairedIntervention(workspace)
          : pairLeg
            ? await pairedDesktop(workspace, pairLeg, retry)
            : undefined;
    // F3 must not inherit a user-selected reporter or main Agent.
    const providers = history
      ? new HandoffProvider()
      : intervention || scenario === "observation"
        ? new ObservationProviders(undefined)
        : undefined;
    const persistence = recoveryDatabase
      ? new SqliteStore(recoveryDatabase)
      : undefined;
    const server = await startRunnerServer({
      providers: paired?.providers ?? providers,
      instance,
      workspace,
      codex,
      persistence,
      settingsHistoryPath: recoveryDatabase,
      requestedPort: 4310,
    });
    await done;
    await server.close();
    if (audit) {
      const business = calls.filter(
        (method) =>
          !["initialize", "model/list", "collaborationMode/list"].includes(
            method,
          ),
      );
      if (paired) {
        const expected =
          pairLeg === "paired-followup" || pairLeg === "paired-revise"
            ? "thread/start,turn/start"
            : "";
        if (business.join() !== expected || !calls.includes("initialize"))
          throw new Error("unexpected_native_call");
        paired.verify();
      } else if (payment || replay) {
        const expected = payment
          ? [
              "thread/start",
              "turn/start",
              ...(leg === "live" ? ["turn/start"] : []),
            ]
          : [];
        if (
          business.join() !== expected.join() ||
          !calls.includes("initialize")
        )
          throw new Error("payment_native_request");
        process.stdout.write(`CORAX_PAYMENT_RPC ${expected.length}\n`);
      } else {
        const expected = {
          "thread/start": 5,
          "turn/start": 5,
          "turn/interrupt": 1,
          "turn/steer": scenario === "intervention" ? 1 : 0,
          "thread/unsubscribe": 4,
        };
        const valid =
          business.length === (scenario === "intervention" ? 16 : 15) &&
          Object.entries(expected).every(
            ([method, n]) => business.filter((m) => m === method).length === n,
          );
        process.stdout.write(
          valid
            ? "CORAX_INTERVENTION_RPC verified\n"
            : "CORAX_WINDOW_REASON intervention_rpc\nCORAX_WINDOW failed\n",
        );
      }
    }
    project?.verify();
    if (providers instanceof HandoffProvider) providers.verify();
  } finally {
    paired?.clear();
    if (audit) codex.off("requestMethod", count);
    if (project) codex.off("requestMethod", project.outgoing);
    clearInterval(watch);
    process.stdin.pause();
    process.stdin.off("end", stop);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
run().catch(() => {
  console.error("Corax dev-isolated runner error: observation_failed");
  process.exitCode = 1;
});
