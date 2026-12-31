import { counters } from "./usage-counters.js";
import type { DatabaseSync } from "node:sqlite";
import {
  isAnchor,
  isDelivery,
  isTurnStat,
  isMaterials,
  isPending,
  type DeskResult,
  type PendingInput,
  type ContextReference,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
export class DeskRecords {
  constructor(private db: DatabaseSync) {}
  ensure() {
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS desk_record_v1(owner TEXT NOT NULL, name TEXT NOT NULL, revision INTEGER NOT NULL, value TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(owner,name))`,
    );
  }
  beginReading(group: string, thread: string, seen: number) {
    this.ensure();
    this.db
      .prepare(
        "INSERT OR IGNORE INTO desk_record_v1(owner,name,revision,value,updated) VALUES(?,'reading',1,?,?)",
      )
      .run(
        group,
        JSON.stringify({ thread, state: { seen, point: null } }),
        Date.now(),
      );
  }
  through(group: string, thread: string) {
    const row = this.db
      .prepare(
        "SELECT MAX(seq) AS last FROM event WHERE session_id=? AND thread_id=?",
      )
      .get(group, thread);
    return Number(row?.last ?? 0);
  }
  get(owner: string, name: string): Record<string, unknown> | undefined {
    this.ensure();
    const row = this.db
      .prepare("SELECT value FROM desk_record_v1 WHERE owner=? AND name=?")
      .get(owner, name);
    if (!row) return;
    const value = JSON.parse(String(row.value));
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw Error("desk_invalid");
    return value;
  }
  set(owner: string, name: string, value: object, expected?: number) {
    this.ensure();
    const str = JSON.stringify(value);
    if (Buffer.byteLength(str) > 480 * 1024) throw Error("desk_limit");
    const changed =
      expected === undefined || expected === 0
        ? this.db
            .prepare(
              `INSERT INTO desk_record_v1 VALUES(?,?,1,?,?) ON CONFLICT(owner,name) DO UPDATE SET value=excluded.value,updated=excluded.updated,revision=revision+1 WHERE ?=1`,
            )
            .run(owner, name, str, Date.now(), expected === undefined ? 1 : 0)
        : this.db
            .prepare(
              "UPDATE desk_record_v1 SET revision=revision+1,value=?,updated=? WHERE owner=? AND name=? AND revision=?",
            )
            .run(str, Date.now(), owner, name, expected);
    if (!changed.changes) throw Error("desk_conflict");
  }
  save(owner: string, revision: number, items: PendingInput[]) {
    if (
      !isPending(items) ||
      items.some(
        (i) =>
          redactSensitiveText(i.text, 65536) !== i.text ||
          i.materials.some(
            (m) =>
              m.kind !== "image" &&
              redactSensitiveText(m.text, 120000) !== m.text,
          ),
      )
    )
      throw Error("desk_invalid");
    this.set(owner, "queue", { items, revision: revision + 1 }, revision);
    return revision + 1;
  }
  confirmed(owner: string, message: string, seq: number) {
    return !!this.db
      .prepare(
        `SELECT 1 FROM event WHERE session_id=? AND type='turn.started' AND seq>? AND json_extract(payload_json,'$.messageId')=?`,
      )
      .get(owner, seq, message);
  }
  counters(owner: string, since: number) {
    return counters(this.db, owner, since);
  }
  deliveries(group: string, thread: string) {
    this.ensure();
    const rows = this.db
      .prepare(
        `SELECT json_extract(value,'$.revision.action') AS action,
      json_extract(value,'$.revision.argument') AS argument,json_extract(value,'$.head') AS head,
      json_extract(value,'$.branch') AS branch,json_extract(value,'$.state') AS state,
      json_extract(value,'$.result') AS result,updated AS at FROM desk_record_v1
      WHERE owner='repository' AND name GLOB 'git:*' AND json_valid(value)
      AND json_extract(value,'$.revision.source.group')=? AND json_extract(value,'$.revision.source.thread')=?
      ORDER BY updated DESC,rowid DESC LIMIT 20`,
      )
      .all(group, thread);
    return rows
      .map(({ action, argument, head, branch, state, result, at }) => ({
        action,
        head,
        branch,
        at,
        state: state === "completed" ? state : "unknown",
        result: state === "completed" ? result : "",
        target: action === "pr" || action === "merge" ? argument : "",
      }))
      .filter(isDelivery);
  }
  load(owner: string): Extract<DeskResult, { kind: "load" }> {
    const queue = this.get(owner, "queue") ?? { items: [], revision: 0 };
    const source = this.get(owner, "parent");
    const parent = source?.anchor;
    if (
      !isPending(queue.items) ||
      typeof queue.revision !== "number" ||
      (parent !== undefined && !isAnchor(parent))
    )
      throw Error("desk_invalid");
    const references: { id: string; items: ContextReference[] }[] = [];
    const notes: { turn: string; text: string; status: string }[] = [];
    let remaining = 310 * 1024;
    for (const row of this.db
      .prepare(
        `SELECT name,value FROM desk_record_v1 WHERE owner=? AND (name LIKE 'ref:%' OR name LIKE 'note:%') ORDER BY updated DESC LIMIT 96`,
      )
      .iterate(owner)) {
      const str = String(row.value);
      remaining -= Buffer.byteLength(str) + 128;
      if (remaining < 0) break;
      const data = JSON.parse(str);
      if (
        String(row.name).startsWith("ref:") &&
        isMaterials(data.items) &&
        references.length < 64
      )
        references.push({ id: String(row.name).slice(4), items: data.items });
      if (String(row.name).startsWith("note:") && notes.length < 32)
        notes.push(data);
    }
    return {
      kind: "load",
      stats: this.db
        .prepare(
          `SELECT json_extract(value,'$.stat') AS stat FROM desk_record_v1 WHERE owner=? AND name GLOB 'turn:*' AND json_valid(value) ORDER BY updated DESC,rowid DESC LIMIT 96`,
        )
        .all(owner)
        .map((r) => JSON.parse(String(r.stat)) as unknown)
        .filter(isTurnStat),
      revision: queue.revision,
      items: queue.items.filter((item) => !this.confirmed(owner, item.id, 0)),
      ...(source?.truncated === true ? { truncated: true } : {}),
      ...(source?.reanswer === true ? { reanswer: true } : {}),
      ...(parent ? { parent } : {}),
      older: this.db
        .prepare(
          "SELECT name FROM desk_record_v1 WHERE owner=? AND name LIKE 'ref:%' ORDER BY updated DESC LIMIT 512",
        )
        .all(owner)
        .map((r) => String(r.name).slice(4))
        .filter((id) => !references.some((r) => r.id === id)),
      references,
      notes: notes.reverse(),
    };
  }
}
