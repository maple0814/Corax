import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { localColdProject } from "./local-cold-project.js";
import { bootRestart } from "./native-restart-process.js";
import {
  usesOfflineTurns,
  type RestartFrame,
  type RestartMode,
} from "./native-restart-contract.js";
import { activeLocalRestart } from "./active-local-restart.js";
import {
  restartSnapshot,
  verifyActiveRecovery,
  verifyActiveContinuation,
} from "./native-restart-history.js";
import {
  closedPort,
  restartAbsent,
  signalRestartGroup,
  waitRestartExit,
} from "./native-restart-signal.js";

type RestartInterruption = {
  phase: "starting" | "ready" | "paused" | "before-seed" | "after-recover";
  signal: "SIGINT" | "SIGTERM";
};
export async function nativeRestartScenario(
  mode: RestartMode,
  interruption?: RestartInterruption,
) {
  assert.equal(process.platform, "darwin");
  if (interruption) {
    const turn = ["before-seed", "after-recover"].includes(interruption.phase);
    assert.equal(mode, turn ? "active" : "synthetic");
  }
  const unconfirmed = mode === "unconfirmed";
  const project = localColdProject(usesOfflineTurns(mode) ? "synthetic" : mode);
  const children: ReturnType<typeof bootRestart>[] = [];
  const natives: Extract<RestartFrame, { type: "ready" }>[] = [];
  let interrupted = false;
  let blockedSpawns: number | undefined;
  let confirmedTurns = 0;
  const requests = () => children.reduce((n, c) => n + c.turnRequests(), 0);
  const start = (stage: "seed" | "blocked" | "recover") => {
    assert(!interrupted);
    const child = bootRestart(project, stage, mode);
    children.push(child);
    return child;
  };
  let phase = "seed",
    failure = false,
    cleanupVerified = true,
    pauseConfirmed = false,
    resumeRequested = false,
    paused: string | undefined;
  function resumePaused() {
    if (!paused || !natives[0] || resumeRequested) return;
    signalRestartGroup(natives[0].pid, natives[0].group, "SIGCONT");
    if (pauseConfirmed) resumeRequested = true;
  }
  function interrupt() {
    interrupted = true;
    failure = true;
    try {
      resumePaused();
    } catch {
      /* Preserve receipts for an identity that cannot be confirmed. */
    }
  }
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  const injectInterrupt = (at: RestartInterruption["phase"]) => {
    if (interruption?.phase === at) process.emit(interruption.signal);
  };
  const active = usesOfflineTurns(mode)
    ? activeLocalRestart(project, mode, (point) => {
        if (point) injectInterrupt(point);
        assert(!interrupted);
      })
    : undefined;
  const read = () => restartSnapshot(project.workspace, !!active);
  try {
    const seed = start("seed");
    injectInterrupt("starting");
    const ready = await seed.take("ready");
    natives.push(ready);
    injectInterrupt("ready");
    assert(!interrupted);
    assert.equal(ready.methods, 2);
    const forged = ready.group.map((m) =>
      m.pid === ready.pid ? { ...m, stamp: "invalid" } : m,
    );
    assert.throws(() => signalRestartGroup(ready.pid, forged, "SIGTERM"));
    assert(!restartAbsent(ready.pid) && !restartAbsent(ready.pid, true));
    phase = "seed-history";
    const events = await active?.run("seed", seed, ready.port);
    const baseline = read();
    assert.deepEqual(
      baseline.counts,
      events ? [1, 1, unconfirmed ? 0 : 1, events] : [0, 0, 0, 0],
    );
    assert(
      baseline.owners.length === 1 && baseline.owners[0].status === "running",
    );
    paused = project.plan(
      "native-pause",
      "process_group_pause",
      "probe:owned-native-group",
    );
    project.update(paused, {
      expectedIdentity: {
        pid: ready.pid,
        processGroupId: ready.pid,
        leaderStamp: ready.group.find((m) => m.pid === ready.pid)!.stamp,
        groupMembers: JSON.stringify(ready.group),
      },
    });
    assert(!interrupted);
    seed.send("pause-crash");
    await seed.take("paused");
    pauseConfirmed = true;
    project.update(paused, { status: "created" });
    await seed.end(true);
    injectInterrupt("paused");
    assert(!interrupted);
    assert(
      restartAbsent(seed.pid) &&
        !restartAbsent(ready.pid) &&
        !restartAbsent(ready.pid, true),
    );
    await closedPort(ready.port);
    assert(
      existsSync(
        join(project.workspace, ".corax/dev/dev-restart-seed/manifest.json"),
      ),
    );
    assert.deepEqual(read(), baseline);
    project.check();
    console.log(
      "native restart",
      mode,
      "crashed Runner with live native verified",
    );
    phase = "blocked";
    const blocked = start("blocked");
    blockedSpawns = (await blocked.take("rejected")).spawns;
    await blocked.end();
    assert.deepEqual(read(), baseline);
    assert(!restartAbsent(ready.pid) && !restartAbsent(ready.pid, true));
    project.check();
    console.log(
      "native restart",
      mode,
      "rejected live native before candidate spawn",
    );
    phase = "resume-native";
    resumePaused();
    assert(await waitRestartExit(ready.pid));
    project.update(paused, { status: "removed" });
    phase = "recover";
    const recovered = start("recover");
    const next = await recovered.take("ready");
    natives.push(next);
    assert(
      next.methods === 2 &&
        next.pid !== ready.pid &&
        new Set([seed.pid, blocked.pid, recovered.pid]).size === 3,
    );
    const current = read();
    if (active) {
      assert(current.history && baseline.history);
      verifyActiveRecovery(baseline.history, current.history, unconfirmed);
    } else assert.deepEqual(current.counts, [0, 0, 0, 0]);
    assert(
      current.owners.length === 2 &&
        current.owners.filter((o) => o.status === "exited").length === 1 &&
        current.owners.filter((o) => o.status === "running").length === 1,
    );
    phase = "recovered-history";
    const total = await active?.run("recover", recovered, next.port);
    recovered.send("stop");
    const stopped = await recovered.take("stopped");
    assert(stopped.methods === 2 && !stopped.failed);
    await recovered.end();
    assert(await waitRestartExit(next.pid));
    await closedPort(next.port);
    assert(
      !existsSync(join(project.workspace, ".corax/dev/dev-restart-recover")),
    );
    const final = read();
    assert.deepEqual(
      final.counts,
      total ? [1, 1, unconfirmed ? 1 : 2, total] : [0, 0, 0, 0],
    );
    if (active) {
      assert(final.history);
      verifyActiveContinuation(final.history, unconfirmed);
      confirmedTurns = final.history.turns.length;
      console.log("offline restart verified", {
        events,
        total,
        requests: requests(),
        confirmedTurns,
      });
    }
    assert(
      final.owners.length === 2 &&
        final.owners.every(
          (o) => o.status === "exited" && o.exited_at !== null,
        ),
    );
    project.check();
    if (!active) console.log("native restart", mode, "verified handshake only");
  } catch {
    failure = true;
    console.error("native restart", mode, "stopped", phase);
  }
  try {
    resumePaused();
  } catch {
    failure = true;
    cleanupVerified = false;
  }
  for (const child of children) {
    try {
      if (!restartAbsent(child.pid)) await child.abort();
      assert(restartAbsent(child.pid));
    } catch {
      failure = true;
      cleanupVerified = false;
    }
  }
  for (const native of natives) {
    if (restartAbsent(native.pid) && restartAbsent(native.pid, true)) continue;
    try {
      if (native !== natives[0] || !resumeRequested)
        signalRestartGroup(native.pid, native.group, "SIGCONT");
      if (!(await waitRestartExit(native.pid, 2000))) {
        signalRestartGroup(native.pid, native.group, "SIGTERM");
        if (!(await waitRestartExit(native.pid)))
          throw new Error("native_not_stopped");
      }
      if (paused) project.update(paused, { status: "removed" });
    } catch {
      failure = true;
      cleanupVerified = false;
      console.error(
        "native restart",
        mode,
        "native cleanup unverified, receipts retained",
      );
    }
  }
  for (const native of natives) {
    try {
      await closedPort(native.port);
    } catch {
      failure = true;
      cleanupVerified = false;
    }
  }
  if (
    paused &&
    natives[0] &&
    restartAbsent(natives[0].pid) &&
    restartAbsent(natives[0].pid, true)
  ) {
    try {
      project.update(paused, { status: "removed" });
    } catch {
      failure = true;
      cleanupVerified = false;
    }
  }
  try {
    project.retain(failure);
    if (active && interrupted && interruption)
      assert.equal(
        read().counts[2],
        interruption.phase === "before-seed" ? 0 : 1,
      );
  } catch {
    failure = true;
    cleanupVerified = false;
  }
  process.off("SIGINT", interrupt);
  process.off("SIGTERM", interrupt);
  if (interrupted && cleanupVerified)
    throw new Error("native_restart_interrupted");
  if (failure || interrupted) throw new Error("native_restart_failed");
  return {
    runners: children.length,
    natives: natives.length,
    blockedSpawns,
    modelRequests: mode === "real" ? requests() : 0,
    ...(active ? { simulatedRequests: requests(), confirmedTurns } : {}),
  };
}
