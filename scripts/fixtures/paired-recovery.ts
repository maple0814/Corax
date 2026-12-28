import assert from "node:assert/strict";
import { guardV2 as revision, verifyPairedPayment } from "./paired-payment.js";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  isImplementation,
  isWorkflowGraph,
  isContextAudit,
} from "@corax/protocol";
import { projectRoot } from "../../apps/runner/src/config/index.js";
import { decodeEventRow } from "../../apps/runner/src/persistence/event-row.js";
import { fileDigest } from "../../apps/runner/src/persistence/backup.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { Providers } from "../../apps/runner/src/providers/service.js";
import { desktopScenario, outputs } from "./paired-api.js";
import { pairedExports } from "./paired-exports.js";
import { pairedCheckpoint } from "./paired-desktop.js";
import {
  verifiedBackup,
  restoreRegisteredCopy,
  recoveryDatabasePath,
} from "./payment-recovery.js";

const request = "请仅修改 guard.js，只有未见过且原子认领成功的回调才能入账。";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
type Previous = ReturnType<typeof pairedCheckpoint>;
function identity(path: string, dir = false) {
  const s = lstatSync(path);
  assert(
    realpathSync(path) === path &&
      (dir
        ? s.isDirectory()
        : s.isFile() &&
          s.nlink === 1 &&
          s.size > 0 &&
          s.size < 8 * 1024 * 1024),
  );
  return { device: s.dev, inode: s.ino };
}
function files(workspace: string, v2: boolean) {
  assert.deepEqual(readdirSync(workspace).sort(), [
    ".corax",
    "guard.js",
    "notify.js",
  ]);
  return outputs.map((o, i) => {
    const path = join(workspace, o.path),
      id = identity(path);
    assert.equal(fileDigest(path), hash(i === 0 && v2 ? revision : o.text));
    return id;
  });
}
function read(path: string) {
  identity(path);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(
      db.prepare("PRAGMA integrity_check").get()?.integrity_check,
      "ok",
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM conversation").get()?.n,
      1,
    );
    const rows = db.prepare("SELECT * FROM event ORDER BY seq LIMIT 64").all();
    assert(
      rows.length < 64 &&
        rows.every(
          (r, i) =>
            r.seq === i + 1 &&
            r.session_id === rows[0].session_id &&
            r.thread_id === rows[0].thread_id,
        ),
    );
    const events = rows.map((row, i) => decodeEventRow(row, i));
    return { rows, events };
  } finally {
    db.close();
  }
}
export function pairedRecoveryRoot(workspace: string) {
  assert(
    basename(workspace) === "workspace" &&
      /^dev-window-probe-[a-f0-9-]{36}$/.test(basename(dirname(workspace))) &&
      dirname(dirname(workspace)) === join(projectRoot(), ".corax/dev"),
  );
  identity(workspace, true);
  const parent = dirname(workspaceDatabasePath(workspace));
  identity(parent, true);
  return join(parent, "pair-recovery");
}
export function revisionEnvironment(workspace: string, retry: boolean) {
  const saved = pairedCheckpoint(workspace, true, true, retry);
  assert.equal(saved.checkpoint, process.env.CORAX_PAIR_CHECKPOINT);
  return {
    CORAX_PAIR_V2: hash(revision),
    CORAX_PAIR_REQUEST: hash(request),
    CORAX_PAIR_RUN: JSON.parse(
      String(saved.rows[saved.graphIndex].payload_json),
    ).runId as string,
  };
}
function approve(workspace: string, saved: Previous, allowed: boolean) {
  const db = workspaceDatabasePath(workspace);
  assert.deepEqual(
    [
      identity(workspace, true),
      identity(db),
      identity(join(dirname(db), "providers/settings.sqlite")),
      ...files(workspace, false),
    ],
    saved.ids,
  );
  const { rows, events } = read(db);
  assert.deepEqual(rows.slice(0, saved.rows.length), saved.rows);
  // The window receives its acknowledgement independently of stdout delivery.
  // A late first signal may already see the decision; it never permits a write.
  const tail = events.slice(saved.rows.length);
  const decided = tail.length === 6;
  const expected = [
    "message.created",
    "turn.starting",
    "turn.started",
    "activity.updated",
    "approval.requested",
    ...(decided ? ["approval.resolved"] : []),
  ];
  assert.deepEqual(
    tail.map((e) => e.type),
    expected,
  );
  const [message, starting, start, file, ask, done] = tail;
  assert(
    message.payload.text === request &&
      isContextAudit(starting.payload.context) &&
      starting.payload.context.historyThroughSeq === saved.rows.length,
  );
  assert(
    start.payload.source === "native" &&
      start.payload.nativeThread === "pair-revision" &&
      start.payload.model === "fixture" &&
      start.payload.nativeMode === undefined &&
      start.turnId === "pair-edit",
  );
  assert(
    tail
      .slice(3)
      .every((e) => e.turnId === start.turnId && e.itemId === "guard-edit"),
  );
  assert(file.payload.kind === "file" && file.payload.status === "running");
  assert.deepEqual(file.payload.changes, [
    { operation: "update", path: "guard.js" },
  ]);
  assert(
    ask.payload.kind === "file_change" &&
      ask.payload.canAccept === true &&
      ask.payload.status === "requested" &&
      ask.payload.approvalId,
  );
  if (!decided) {
    assert(!allowed);
    return;
  }
  assert(
    done.payload.approvalId === ask.payload.approvalId &&
      done.payload.kind === ask.payload.kind &&
      done.payload.decision === "accept" &&
      done.payload.status === "responded",
  );
  if (!allowed) return;
  const path = join(workspace, "guard.js"),
    fd = openSync(path, constants.O_RDWR | constants.O_NOFOLLOW);
  try {
    const held = fstatSync(fd);
    assert(
      held.isFile() &&
        held.nlink === 1 &&
        held.ino === saved.ids[3].inode &&
        held.dev === saved.ids[3].device &&
        held.size === Buffer.byteLength(outputs[0].text),
    );
    assert.equal(readFileSync(fd, "utf8"), outputs[0].text);
    assert(revision.length > held.size);
    assert.equal(
      writeSync(fd, revision, 0, "utf8"),
      Buffer.byteLength(revision),
    );
  } finally {
    closeSync(fd);
  }
  assert.deepEqual(files(workspace, true), saved.ids.slice(3));
  verifyPairedPayment(true);
}
function verifyFinal(path: string, saved: Previous) {
  const { rows, events } = read(path);
  assert.deepEqual(rows.slice(0, saved.rows.length), saved.rows);
  assert.deepEqual(
    events.slice(saved.rows.length + 6).map((e) => e.type),
    [
      "activity.updated",
      "turn.completed",
      "diagram.created",
      "diagram.reviewed",
    ],
  );
  const [file, end, snapshot, opinion] = events.slice(saved.rows.length + 6);
  assert(
    file.itemId === "guard-edit" &&
      file.turnId === "pair-edit" &&
      file.payload.kind === "file" &&
      file.payload.status === "completed" &&
      end.turnId === file.turnId,
  );
  assert.deepEqual(file.payload.changes, [
    { operation: "update", path: "guard.js" },
  ]);
  const v1 = events[saved.graphIndex + 1].payload,
    v2 = snapshot.payload;
  assert(
    isImplementation(v1) &&
      isImplementation(v2) &&
      v1.source === "workflow" &&
      v2.source === "native" &&
      v1.id !== v2.id &&
      v2.basis === end.turnId &&
      v2.sessionId === end.sessionId &&
      v2.status === "completed" &&
      v2.tests === "unknown" &&
      !v2.gaps.length &&
      v2.changes === 1 &&
      v2.files.length === 2,
  );
  const guard = v2.files.find((f) => f.path === "guard.js"),
    notify = v2.files.find((f) => f.path === "notify.js");
  assert(
    guard?.digest === hash(revision) &&
      guard.evidence === file.seq &&
      guard.step === null &&
      notify?.digest === hash(outputs[1].text) &&
      notify.evidence === null &&
      notify.step === null,
  );
  const node = v2.actions.findIndex(
    (a) => a.kind === "condition" && a.line === 3 && v2.files[a.file] === guard,
  );
  assert(node >= 0);
  assert.deepEqual(opinion.payload, { id: v2.id, node, decision: "accepted" });
  return rows;
}
export function checkedPairedRecovery(workspace: string, retry: boolean) {
  const root = pairedRecoveryRoot(workspace),
    target = recoveryDatabasePath(root);
  identity(root, true);
  identity(target);
  const backup = verifiedBackup(workspace);
  assert.equal(backup.hash, process.env.CORAX_PAIR_CHECKPOINT);
  assert.equal(fileDigest(target), backup.hash);
  assert.deepEqual(readdirSync(root).sort(), [
    "asset-manifest.json",
    "history.sqlite",
  ]);
  files(workspace, true);
  const { events } = read(target);
  const { graphIndex } = desktopScenario(retry);
  const graph = events[graphIndex].payload;
  assert(
    events.length === graphIndex + 18 &&
      isWorkflowGraph(graph) &&
      graph.hash === process.env.CORAX_PAIR_HASH,
  );
  return root;
}
export function restoredPair(path: string) {
  let attempted = false;
  const reject = (): never => {
    attempted = true;
    throw Error("unexpected_service");
  };
  const providers = new Providers(path, reject, reject);
  assert.deepEqual(providers.settings().providers, []);
  return {
    providers,
    clear: () => providers.close(),
    verify() {
      assert(!attempted);
      console.log("CORAX_PAIRED_RPC paired-restore");
    },
  };
}
export async function exerciseRevision(
  workspace: string,
  saved: Previous,
  run: (
    leg: "paired-revise" | "paired-restore",
    saved: { checkpoint: string; hash: string },
    fixture?: {
      stage: (name: string) => void;
      exported: (name: string) => void;
    },
  ) => Promise<void>,
) {
  assert.deepEqual(files(workspace, false), saved.ids.slice(3));
  verifyPairedPayment(false);
  let pending = false,
    written = false;
  const selected: string[] = [];
  await run("paired-revise", saved, {
    exported(name) {
      selected.push(name);
    },
    stage(name) {
      if (name === "approval") {
        approve(workspace, saved, false);
        pending = true;
      }
      if (name === "sources") {
        assert(pending && !written);
        approve(workspace, saved, true);
        written = true;
      }
    },
  });
  assert(written);
  const backup = verifiedBackup(workspace);
  const rows = verifyFinal(backup.original, saved);
  const verifyExports = pairedExports(backup.original, selected);
  assert.deepEqual(read(backup.path).rows, rows);
  const settings = join(dirname(backup.original), "providers/settings.sqlite");
  function closedDigest(path: string) {
    const wal = lstatSync(path + "-wal", { throwIfNoEntry: false });
    assert(!wal || (wal.isFile() && wal.nlink === 1 && wal.size === 0));
    return fileDigest(path);
  }
  const stamp = () => [
    identity(workspace, true),
    identity(backup.original),
    identity(settings),
    ...files(workspace, true),
    closedDigest(backup.original),
    closedDigest(settings),
    closedDigest(backup.path),
    fileDigest(backup.path + ".json"),
  ];
  const original = stamp();
  assert.deepEqual(original.slice(0, 5), saved.ids);
  const target = restoreRegisteredCopy(
    pairedRecoveryRoot(workspace),
    backup.path,
    backup.hash,
  );
  await run("paired-restore", { checkpoint: backup.hash, hash: saved.hash });
  assert.deepEqual(stamp(), original);
  assert.deepEqual(read(backup.original).rows, rows);
  assert.deepEqual(verifyFinal(target, saved), rows);
  verifyExports();
  assert.equal(
    readdirSync(dirname(target)).filter((n) => n.startsWith("report-")).length,
    0,
  );
  console.log("paired recovery verified", {
    events: rows.length,
    original: saved.rows.length,
    versions: 2,
    opinions: 2,
    connections: 0,
    backup: backup.hash,
    added: 0,
  });
}
