import { randomUUID, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { basename, dirname, join } from "node:path";
import {
  isMemoryRecord,
  isMemoryCommand,
  type MemoryRecord,
  type MemoryScope,
  type MemoryCommand,
} from "@corax/protocol";
import { DatabaseAssets } from "../persistence/database-assets.js";
import { redactSensitiveText, sensitivePrefix } from "../security/redaction.js";
import { rootIdentity } from "../workspace/approved-files.js";
export type Origin = {
  runId: string;
  stepId: string;
  eventId: string;
  file: string;
  sha256: string;
};
export function memoryPath(history: string) {
  const dir = dirname(history);
  return join(
    /^workspace-[a-f0-9]{32}$/.test(basename(dir)) ? dirname(dir) : dir,
    "memory",
    "memory.sqlite",
  );
}
export function memoryOwners(workspace: string, model: string, runId?: string) {
  const project = createHash("sha256").update(workspace).digest("hex");
  return {
    global: "local",
    project,
    workspace: project + ":" + rootIdentity(workspace),
    execution: model ? project + ":" + model : "",
    run: runId ? project + ":" + runId : "",
  };
}
export type Owners = ReturnType<typeof memoryOwners>;
function safe(key: string, value: string) {
  const raw = key + " " + value;
  return (
    !sensitivePrefix.test(raw) &&
    !/(?:token|pass[w]ord|passwd|cookie|authorization|credentials?|api[_.-]?key|secret|private[_.-]?key|密钥|密码|令牌|口令|[\r\n]|[a-zA-Z0-9_-]{32,}|\S+@\S+\.\S+|https?:\/\/[^/]+@)/i.test(
      raw,
    ) &&
    redactSensitiveText(raw) === raw
  );
}
export class MemoryStore {
  private readonly db: DatabaseSync;
  constructor(
    path: string,
    private readonly now = Date.now,
  ) {
    const assets = new DatabaseAssets(path);
    this.db = new DatabaseSync(path);
    try {
      this.db.exec(
        `PRAGMA journal_mode=WAL;PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS memory_record(id TEXT PRIMARY KEY,owner TEXT NOT NULL,body TEXT NOT NULL);CREATE INDEX IF NOT EXISTS memory_owner ON memory_record(owner)`,
      );
      assets.writeAssetReceipt("created");
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  close() {
    this.db.close();
  }
  private put(x: MemoryRecord) {
    if (!isMemoryRecord(x)) throw new Error("invalid_memory");
    this.db
      .prepare(
        "INSERT INTO memory_record VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
      )
      .run(x.id, x.owner, JSON.stringify(x));
  }
  list(owners: Owners) {
    const rows = this.db
      .prepare(
        `SELECT id,owner,body FROM memory_record WHERE owner IN (?,?,?,?,?) ORDER BY json_extract(body,'$.updated') DESC,rowid DESC LIMIT 640`,
      )
      .all(...Object.values(owners));
    return rows.map((row) => {
      const x: unknown = JSON.parse(String(row.body));
      if (
        !isMemoryRecord(x) ||
        row.id !== x.id ||
        row.owner !== x.owner ||
        !x.owner ||
        owners[x.scope] !== x.owner ||
        (x.source === "user" && !safe(x.key, x.value)) ||
        (x.source === "verification" &&
          !/^SHA-256: [0-9a-f]{64}$/.test(x.value))
      )
        throw new Error("invalid_memory");
      if (x.expires <= this.now() && ["candidate", "active"].includes(x.state))
        x.state = "expired";
      return x;
    });
  }
  context(owners: Owners, key?: string) {
    const selected = new Map<string, MemoryRecord>();
    const priorities: MemoryScope[] = [
      "run",
      "execution",
      "workspace",
      "project",
      "global",
    ];
    for (const x of this.list(owners).sort(
      (a, b) => priorities.indexOf(a.scope) - priorities.indexOf(b.scope),
    )) {
      if (
        x.state !== "active" ||
        x.confidence !== 1 ||
        selected.has(x.key) ||
        (key && key !== x.key)
      )
        continue;
      selected.set(x.key, x);
    }
    return [...selected.values()].map((x) => ({
      id: x.id,
      scope: x.scope,
      key: x.key,
      value: x.value,
      source: x.source,
    }));
  }
  command(command: MemoryCommand, owners: Owners, source?: Origin) {
    if (!isMemoryCommand(command)) throw new Error("invalid_memory");
    const now = this.now();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const all = this.list(owners);
      if (
        command.type === "memory.propose" ||
        command.type === "memory.extract"
      ) {
        if (all.length >= 128) throw new Error("memory_limit");
        const fromUser = command.type === "memory.propose";
        if (!fromUser && !source) throw new Error("missing_evidence");
        const scope = fromUser ? command.scope : "run";
        const key = fromUser
          ? command.key
          : "file." + source!.sha256.slice(0, 16);
        const value = fromUser ? command.value : "SHA-256: " + source!.sha256;
        if (!owners[scope] || (fromUser && !safe(key, value)))
          throw new Error("sensitive_memory");
        const id = randomUUID();
        this.put({
          id,
          key,
          value,
          scope,
          owner: owners[scope],
          source: fromUser ? "user" : "verification",
          provenance: fromUser
            ? command.anchor
              ? `message:${command.anchor.group}:${command.anchor.seq}:${command.anchor.message}`
              : "user:" + id
            : [source!.runId, source!.stepId, source!.eventId].join(":"),
          state: "candidate",
          confidence: 0,
          created: now,
          updated: now,
          expires: now + (fromUser ? command.days : 1) * 86400000,
          redacted: false,
        });
      } else if (command.type !== "memory.list") {
        const x = all.find((y) => y.id === command.id);
        if (!x) throw new Error("missing_memory");
        if (command.type === "memory.delete")
          this.db
            .prepare("DELETE FROM memory_record WHERE id=? AND owner=?")
            .run(x.id, x.owner);
        else if (command.type === "memory.confirm") {
          if (x.state !== "candidate") throw new Error("invalid_memory");
          for (const old of all)
            if (
              old.scope === x.scope &&
              old.key === x.key &&
              old.id !== x.id &&
              (old.state === "active" || old.state === "candidate")
            )
              this.put({ ...old, state: "superseded", updated: now });
          this.put({ ...x, state: "active", confidence: 1, updated: now });
        } else {
          if (!["candidate", "active"].includes(x.state))
            throw new Error("invalid_memory");
          this.put({ ...x, state: "revoked", updated: now });
        }
      }
      const offset = command.type === "memory.list" ? (command.offset ?? 0) : 0;
      const memories = this.list(owners).slice(offset, offset + 128);
      this.db.exec("COMMIT");
      return memories;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}
