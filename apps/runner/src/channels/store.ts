import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  openSync,
  lstatSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
  fsyncSync,
} from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import {
  isChannelConfig,
  isProviderId,
  validChannelSecret,
  type ChannelConfig,
  type ChannelKind,
  type ChannelError,
} from "@corax/protocol";
import type { Vault } from "../providers/credentials.js";
import { text } from "../persistence/sqlite-values.js";
export class ChannelFailure extends Error {
  constructor(readonly code: ChannelError) {
    super(code);
  }
}
export type Binding = { id: string; config: ChannelConfig };
export class ChannelStore {
  private readonly marker: string;
  constructor(
    private db: DatabaseSync,
    private path: string,
    private vault: Vault,
  ) {
    this.marker = path + ".channels";
    db.exec(`CREATE TABLE IF NOT EXISTS bot_channel(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL, phase TEXT NOT NULL CHECK(phase IN ('planned','active','removing')));
  CREATE UNIQUE INDEX IF NOT EXISTS active_channel ON bot_channel(kind) WHERE phase='active';
  CREATE TABLE IF NOT EXISTS bot_receipt(identity TEXT PRIMARY KEY, received INTEGER NOT NULL);`);
  }
  rows() {
    const rows = this.db
      .prepare("SELECT id,kind,body,phase FROM bot_channel LIMIT 17")
      .all();
    if (rows.length > 16) throw new ChannelFailure("channel_storage");
    return rows.map((r) => {
      const config: unknown = JSON.parse(text(r, "body"));
      if (
        !isProviderId(r.id) ||
        !isChannelConfig(config) ||
        config.kind !== r.kind
      )
        throw new ChannelFailure("channel_storage");
      return { id: r.id, config, phase: text(r, "phase") };
    });
  }
  current(kind: ChannelKind, expected: string) {
    const old = this.rows().find(
      (r) => r.phase === "active" && r.config.kind === kind,
    );
    if ((old?.id ?? "") !== expected) throw new ChannelFailure("channel_stale");
    return old;
  }
  private entry({ id, config }: Binding) {
    const account = createHash("sha256")
      .update(
        JSON.stringify([
          "channel-v1",
          this.path,
          config.kind,
          config.appId,
          id,
        ]),
      )
      .digest("hex");
    return this.vault(account);
  }
  secret(row: Binding) {
    try {
      const secret = this.entry(row).getPassword();
      if (validChannelSecret(row.config.kind, secret)) return secret;
    } catch {
      /* normalize vault errors */
    }
    throw new ChannelFailure("channel_vault");
  }
  // The desktop uninstaller must retain the database while keyring intents exist.
  private markerExists() {
    const stat = lstatSync(this.marker, { throwIfNoEntry: false });
    if (!stat) return false;
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size > 100 ||
      readFileSync(this.marker, "utf8") !== "corax:channel-intents:v1"
    )
      throw new ChannelFailure("channel_storage");
    return true;
  }
  private protect() {
    if (this.markerExists()) return;
    const file = openSync(this.marker, "wx", 0o600);
    try {
      writeFileSync(file, "corax:channel-intents:v1");
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
  }
  private transaction(work: () => void) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      work();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  replace(config: ChannelConfig, secret: string, expected: string) {
    if (!isChannelConfig(config) || !validChannelSecret(config.kind, secret))
      throw new ChannelFailure("channel_invalid");
    const row = { id: randomUUID(), config };
    const entry = (() => {
      try {
        const value = this.entry(row);
        if (value.getPassword() !== null)
          throw new ChannelFailure("channel_vault");
        return value;
      } catch {
        throw new ChannelFailure("channel_vault");
      }
    })();
    this.transaction(() => {
      this.current(config.kind, expected);
      if (this.rows().some((r) => r.phase !== "active"))
        throw new ChannelFailure("channel_cleanup");
      this.db
        .prepare("INSERT INTO bot_channel VALUES(?,?,?,'planned')")
        .run(row.id, config.kind, JSON.stringify(config));
    });
    this.protect();
    try {
      entry.setPassword(secret);
      if (entry.getPassword() !== secret)
        throw new ChannelFailure("channel_vault");
    } catch {
      this.cleanup();
      throw new ChannelFailure("channel_vault");
    }
    this.transaction(() => {
      this.current(config.kind, expected);
      this.db
        .prepare("UPDATE bot_channel SET phase='removing' WHERE id=?")
        .run(expected);
      if (
        !this.db
          .prepare(
            "UPDATE bot_channel SET phase='active' WHERE id=? AND phase='planned'",
          )
          .run(row.id).changes
      )
        throw new ChannelFailure("channel_stale");
    });
    return row;
  }
  remove(row: Binding) {
    if (
      !this.db
        .prepare(
          "UPDATE bot_channel SET phase='removing' WHERE id=? AND phase='active'",
        )
        .run(row.id).changes
    )
      throw new ChannelFailure("channel_stale");
    this.cleanup();
  }
  disable(row: Binding) {
    const config = { ...row.config, enabled: false };
    if (
      !this.db
        .prepare("UPDATE bot_channel SET body=? WHERE id=? AND phase='active'")
        .run(JSON.stringify(config), row.id).changes
    )
      throw new ChannelFailure("channel_stale");
  }
  cleanup() {
    for (const row of this.rows()) {
      if (row.phase === "active") continue;
      try {
        this.transaction(() => {
          if (
            !this.db
              .prepare(
                "SELECT id FROM bot_channel WHERE id=? AND phase!='active'",
              )
              .get(row.id)
          )
            return;
          const entry = this.entry(row);
          if (entry.getPassword() !== null) entry.deletePassword();
          if (entry.getPassword() !== null)
            throw new ChannelFailure("channel_cleanup");
          this.db.prepare("DELETE FROM bot_channel WHERE id=?").run(row.id);
        });
      } catch {
        throw new ChannelFailure("channel_cleanup");
      }
    }
    this.transaction(() => {
      if (!this.rows().length && this.markerExists()) unlinkSync(this.marker);
    });
  }
  receive(row: Binding, id: string) {
    const current = this.current(row.config.kind, row.id);
    if (!current?.config.enabled) return false;
    const identity = createHash("sha256")
      .update(JSON.stringify([row.config.kind, row.config.appId, id]))
      .digest("hex");
    this.db
      .prepare(
        "DELETE FROM bot_receipt WHERE rowid IN (SELECT rowid FROM bot_receipt ORDER BY rowid DESC LIMIT -1 OFFSET 4095)",
      )
      .run();
    return !!this.db
      .prepare("INSERT OR IGNORE INTO bot_receipt VALUES(?,?)")
      .run(identity, Date.now()).changes;
  }
}
