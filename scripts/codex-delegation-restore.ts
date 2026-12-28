import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  isCoraxEvent,
  isWorkflowGraph,
  record,
  type CoraxEvent,
} from "@corax/protocol";
import { checkedDelegationHistory } from "./fixtures/delegation-history.js";
import { projectRoot } from "../apps/runner/src/config/index.js";
import { safeEnvironment } from "../apps/runner/src/codex/environment.js";
import { fileDigest } from "../apps/runner/src/persistence/backup.js";
import { DatabaseAssets } from "../apps/runner/src/persistence/database-assets.js";
import { SqliteStore } from "../apps/runner/src/persistence/sqlite-store.js";

let phase = "capture";

async function capture(retry: boolean, follow: boolean) {
  assert(process.argv.length === 2 || (retry && process.argv.length === 3));
  const instanceId = `dev-delegation-${randomUUID()}`;
  const child = fork(
    new URL("./codex-delegation-smoke.ts", import.meta.url),
    [
      follow
        ? "--snapshot-followup"
        : retry
          ? "--snapshot-retry"
          : "--snapshot",
      instanceId,
    ],
    {
      env: safeEnvironment(),
      execArgv: ["--import", "tsx"],
    },
  );
  let snapshot: unknown,
    messages = 0;
  child.on("message", (data) => {
    messages++;
    if (messages === 1) snapshot = data;
  });
  // The PID in the backup must actually exit before the next process claims it.
  const [status, signal] = await once(child, "close");
  assert(status === 0 && !signal && messages === 1 && record(snapshot));
  assert(snapshot.version === 1);
  const { backupName, events, sessionId, threadId } = snapshot;
  assert(
    typeof backupName === "string" &&
      /^backup-[a-f0-9-]{36}\.sqlite$/.test(backupName),
  );
  assert(
    Array.isArray(events) &&
      events.length > 0 &&
      events.length <= 2048 &&
      events.every(isCoraxEvent),
  );
  assert(
    events[0].type === "session.started" &&
      typeof threadId === "string" &&
      threadId.length > 0 &&
      events.every(
        (e, i) =>
          e.seq === i + 1 &&
          e.sessionId === sessionId &&
          e.threadId === threadId,
      ),
  );
  return { instanceId, backupName, events, sessionId, threadId };
}

function restoreCopy(instanceId: string, name: string) {
  const { folder: dir, sha256 } = checkedDelegationHistory(
    projectRoot(),
    instanceId,
    name,
  );
  assert(sha256);
  const backup = join(dir, name);
  const dest = join(dir, `restore-${randomUUID()}`);
  mkdirSync(dest, { mode: 0o700 });
  const target = join(dest, "history.sqlite");
  const assets = new DatabaseAssets(target);
  const empty = lstatSync(target);
  assert(
    empty.isFile() &&
      empty.size === 0 &&
      empty.nlink === 1 &&
      realpathSync(target) === target,
  );
  const fd = openSync(target, "r+");
  try {
    const actual = fstatSync(fd);
    assert(
      actual.ino === empty.ino &&
        actual.dev === empty.dev &&
        actual.size === 0 &&
        actual.nlink === 1,
    );
    writeFileSync(fd, readFileSync(backup));
  } finally {
    closeSync(fd);
  }
  assert.equal(fileDigest(target), sha256);
  assets.writeAssetReceipt("created");
  return target;
}

function replay(target: string, events: CoraxEvent[]) {
  const store = new SqliteStore(target);
  const owner = `dev-restore-${randomUUID()}`;
  let claimed = false;
  try {
    const recovered = store.claimRunnerProcess(owner, process.pid);
    claimed = true;
    assert.equal(recovered, 0);
    const session = events[0].sessionId;
    const rows: CoraxEvent[] = [];
    for (;;) {
      const page = store.listEvents(session, rows.at(-1)?.seq ?? 0);
      assert(
        page.events.length && rows.length + page.events.length <= events.length,
      );
      rows.push(...page.events);
      if (!page.hasMore) break;
    }
    assert.equal(store.latestSequence(), events.length);
    // Compare the wire representation: SQLite exposes absent optional IDs as undefined.
    const wire: CoraxEvent[] = JSON.parse(JSON.stringify(rows));
    assert.deepEqual(wire, events);
    const graph = rows.find((e) => e.type === "workflow.graph")?.payload;
    assert(isWorkflowGraph(graph));
    assert.deepEqual(
      JSON.parse(JSON.stringify(store.workflow(session, graph.runId))),
      graph,
    );
    return wire;
  } finally {
    try {
      if (claimed) store.recordRunnerProcess(owner, process.pid, {}, "exited");
    } finally {
      store.close();
    }
  }
}

async function main() {
  const follow = process.argv[2] === "--retry-followup";
  const retry = process.argv[2] === "--retry" || follow;
  const { instanceId, backupName, events, sessionId, threadId } = await capture(
    retry,
    follow,
  );
  phase = "backup_receipt";
  const target = restoreCopy(instanceId, backupName);
  phase = "claim_and_replay";
  const cold = replay(target, events);
  console.log(
    "restored: original process exited, receipt and digest verified, graph and all events identical, no new events",
  );
  phase = "desktop_projection";
  const projection = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      join(projectRoot(), "apps/desktop-ui/test/delegation-replay.ts"),
    ],
    {
      input: JSON.stringify({
        sessionId,
        threadId,
        events,
        cold,
        retry,
        follow,
      }),
      env: safeEnvironment(),
      encoding: "utf8",
      timeout: 15000,
      maxBuffer: 2048,
    },
  );
  if (/^failed: [a-z_]+\n$/.test(projection.stdout))
    console.error(projection.stdout.trim());
  assert(
    projection.status === 0 &&
      !projection.signal &&
      projection.stdout === "verified\n",
  );
  console.log(
    `desktop: ${follow ? "five instances including follow-up" : retry ? "four instances, three attempts" : "three instances, two attempts"}, live notice only, filtered targets and restored projection verified`,
  );
}

main().catch(() => {
  console.error("delegation restore failed:", phase);
  process.exitCode = 1;
});
