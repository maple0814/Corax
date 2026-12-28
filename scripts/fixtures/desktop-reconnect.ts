import assert from "node:assert/strict";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { record } from "@corax/protocol";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { decodeEventRow } from "../../apps/runner/src/persistence/event-row.js";
import { returnedDatabase } from "./project-probe.js";
import { coldModels } from "./local-cold-contract.js";

// Crashed instances deliberately retain their original manifests. Only the
// last instance exits normally and must remove its transient directory.
export function retainedCrash(
  dir: string,
  id: string,
  workspace: string,
  runner: number,
  codex: number,
) {
  const path = join(dir, "manifest.json");
  const stat = lstatSync(path);
  assert(
    realpathSync(path) === path &&
      stat.isFile() &&
      stat.nlink === 1 &&
      stat.size <= 65536,
  );
  const m: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert(
    record(m) &&
      m.schemaVersion === 1 &&
      m.instanceId === id &&
      m.mode === "dev-isolated" &&
      m.workspace === workspace &&
      m.instanceDir === dir &&
      Array.isArray(m.assets),
  );
  const assets = m.assets.filter(record);
  for (const [kind, pid] of [
    ["process", codex],
    ["loopback_listener", runner],
  ] as const) {
    const matches = assets.filter(
      (a) =>
        a.assetType === kind &&
        a.owner === "corax_owned" &&
        a.status === "created",
    );
    assert(
      matches.length === 1 &&
        record(matches[0].expectedIdentity) &&
        matches[0].expectedIdentity.pid === pid,
    );
  }
  return true;
}

export function verifyReconnectHistory(
  workspace: string,
  mode: "synthetic" | "real" = "synthetic",
) {
  const identity = returnedDatabase(workspace);
  const db = new DatabaseSync(workspaceDatabasePath(workspace), {
    readOnly: true,
  });
  try {
    assert.equal(
      db.prepare("PRAGMA integrity_check").get()?.integrity_check,
      "ok",
    );
    const count = (table: string) =>
      db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n;
    const rows = db.prepare("SELECT * FROM event ORDER BY seq").all();
    let previous = 0;
    const events = rows.map((row) => {
      const event = decodeEventRow(row, previous);
      previous = event.seq;
      return event;
    });
    assert.equal(count("runner_process"), 3);
    assert.equal(count("runner_process WHERE status='exited'"), 3);
    assert.equal(count("conversation"), 1);
    assert.equal(count("thread"), 1);
    assert.equal(count("turn"), 2);
    assert.equal(count("turn WHERE status='interrupted'"), 1);
    assert.equal(count("turn WHERE status='completed'"), 1);
    assert.equal(count("approval"), 0);
    assert.equal(count("agent_binding WHERE persistence='temporary'"), 2);
    assert.equal(
      count(
        "turn_receipt WHERE message_id LIKE 'send:%' AND turn_id IS NOT NULL",
      ),
      2,
    );
    assert.equal(count("event WHERE type='message.created'"), 2);
    assert.equal(
      events.filter((event) => event.type.startsWith("history.")).length,
      0,
    );
    const messages = events
      .filter((event) => event.type === "message.created")
      .map((event) => event.payload.text)
      .filter((text): text is string => typeof text === "string");
    const marker = messages[0]?.match(/FIRST_MARK: (F1_[a-f0-9]{64})$/)?.[1];
    const deltas = new Map<string, string>();
    for (const event of events) {
      if (event.type === "message.delta" && event.turnId) {
        deltas.set(
          event.turnId,
          (deltas.get(event.turnId) ?? "") + event.payload.delta,
        );
      }
    }
    const turnIds = events
      .filter((event) => event.type === "turn.started")
      .map((event) => event.turnId)
      .filter((id): id is string => !!id);
    assert.equal(turnIds.length, 2);
    if (mode === "real") {
      assert(marker && /^(?:BLUE ?)+$/.test(deltas.get(turnIds[0]) ?? ""));
      assert.equal(deltas.get(turnIds[1])?.trim(), marker);
    } else {
      assert((deltas.get(turnIds[0]) ?? "").includes("partial"));
    }
    assert.equal(
      count("event WHERE payload_json LIKE '%unsent-reconnect-draft%'"),
      0,
    );
    const facts = db
      .prepare(
        `SELECT type, json_extract(payload_json,'$.model') AS model, json_extract(payload_json,'$.reason') AS reason FROM event WHERE type IN ('turn.started','turn.failed','turn.completed','turn.interrupted') OR json_extract(payload_json,'$.reason')='runner_restart' ORDER BY seq LIMIT 5`,
      )
      .all();
    assert.deepEqual(
      facts.map((r) => [r.type, r.model, r.reason]),
      [
        ["turn.started", coldModels[0], null],
        ["session.status", null, "runner_restart"],
        ["turn.started", coldModels[1], null],
        ["turn.completed", coldModels[1], null],
      ],
    );
    console.log("runner-reconnect history verified", {
      events: count("event"),
      owners: 3,
      turns: 2,
      groups: 1,
      interrupted: 1,
      completed: 1,
      realCodex: mode === "real",
    });
  } finally {
    db.close();
    assert.equal(returnedDatabase(workspace), identity);
  }
}

export function verifyToolReconnectHistory(workspace: string) {
  const identity = returnedDatabase(workspace);
  const db = new DatabaseSync(workspaceDatabasePath(workspace), {
    readOnly: true,
  });
  try {
    assert.equal(
      db.prepare("PRAGMA integrity_check").get()?.integrity_check,
      "ok",
    );
    const count = (query: string) => db.prepare(query).get()?.count;
    assert.equal(count("SELECT count(*) AS count FROM conversation"), 1);
    assert.equal(count("SELECT count(*) AS count FROM thread"), 1);
    assert.equal(count("SELECT count(*) AS count FROM turn"), 1);
    assert.equal(
      count("SELECT count(*) AS count FROM turn WHERE status='completed'"),
      1,
    );
    assert.equal(count("SELECT count(*) AS count FROM approval"), 0);
    assert.equal(
      count("SELECT count(*) AS count FROM event WHERE type='message.created'"),
      1,
    );
    assert.equal(
      count(
        "SELECT count(*) AS count FROM turn_receipt WHERE message_id LIKE 'send:%' AND turn_id IS NOT NULL",
      ),
      1,
    );
    assert.equal(count("SELECT count(*) AS count FROM runner_process"), 1);
    assert.equal(
      count(
        "SELECT count(*) AS count FROM runner_process WHERE status='exited'",
      ),
      1,
    );
    assert.deepEqual(readdirSync(workspace).sort(), [".corax"]);
    const threadId = db
      .prepare("SELECT thread_id FROM thread")
      .get()?.thread_id;
    const carrierId = db
      .prepare(
        "SELECT native_id FROM agent_binding WHERE persistence='temporary'",
      )
      .get()?.native_id;
    assert(
      typeof threadId === "string" &&
        typeof carrierId === "string" &&
        threadId !== carrierId,
    );
    const rows = db.prepare("SELECT * FROM event ORDER BY seq").all();
    let previous = 0;
    const events = rows.map((row) => {
      const event = decodeEventRow(row, previous);
      previous = event.seq;
      return event;
    });
    const turns = events
      .filter((event) => event.type === "turn.started")
      .map((event) => event.turnId);
    assert.equal(turns.length, 1);
    const turnId = turns[0];
    assert(turnId);
    const started = events.find(
      (event) => event.type === "turn.started" && event.turnId === turnId,
    );
    assert.equal(started?.payload.nativeThread, carrierId);
    const activities = events.filter(
      (event) => event.type === "activity.updated",
    );
    const tools = activities.filter(
      (event) => event.payload.kind === "command",
    );
    const outputs = activities.filter(
      (event) => event.payload.kind === "output",
    );
    assert.equal(tools.length, 2);
    assert.equal(outputs.length, 1);
    const itemId = tools[0].itemId;
    assert(itemId);
    assert.deepEqual(
      tools.map((event) => [
        event.turnId,
        event.itemId,
        event.payload.kind,
        event.payload.status,
      ]),
      [
        [turnId, itemId, "command", "running"],
        [turnId, itemId, "command", "completed"],
      ],
    );
    assert.equal(outputs[0].turnId, turnId);
    assert.equal(outputs[0].itemId, itemId);
    assert.equal(outputs[0].payload.delta, "synthetic completion");
    const replies = new Map<string, string>();
    for (const event of events) {
      if (
        event.type === "message.delta" &&
        event.turnId === turnId &&
        event.itemId &&
        typeof event.payload.delta === "string"
      )
        replies.set(
          event.itemId,
          (replies.get(event.itemId) ?? "") + event.payload.delta,
        );
    }
    assert.deepEqual([...replies.values()].sort(), [
      "DONE",
      "Starting the synthetic command.",
    ]);
    assert.equal(
      events.filter((event) => event.type === "turn.completed").length,
      1,
    );
    assert.equal(
      events.filter((event) => event.type === "turn.interrupted").length,
      0,
    );
    assert.equal(
      events.filter((event) => event.type.startsWith("history.")).length,
      0,
    );
    assert.equal(
      events.filter((event) => event.type === "plan.revised").length,
      0,
    );
    assert.equal(
      events.filter((event) => event.type.startsWith("run.")).length,
      0,
    );
    console.log("runner tool reconnect history verified", {
      events: events.length,
      groups: 1,
      turns: 1,
      toolStarts: 1,
      toolCompletions: 1,
      toolOutputs: 1,
      finalReplies: 1,
      nativeHistory: 0,
    });
  } finally {
    db.close();
    assert.equal(returnedDatabase(workspace), identity);
  }
}
