import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import {
  mainRef,
  isAgentPolicy,
  defaultPolicy,
  type AgentPolicy,
  isProviderInfo,
  isProviderSettings,
  type ProviderSettings,
  type ProviderInfo,
} from "@corax/protocol";
import { DatabaseAssets } from "../persistence/database-assets.js";
import { text } from "../persistence/sqlite-values.js";
import { Credentials, type Credential, type Vault } from "./credentials.js";
import { ProviderFailure } from "./compatible.js";
export class ProviderStore {
  private readonly db: DatabaseSync;
  private readonly credentials: Credentials;
  constructor(history: string, vault: Vault, databasePath?: string) {
    const path =
      databasePath ?? join(dirname(history), "providers", "settings.sqlite");
    const assets = new DatabaseAssets(path);
    this.credentials = new Credentials(path, vault);
    this.db = new DatabaseSync(path);
    try {
      this.db.exec(
        `PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS connection(id TEXT PRIMARY KEY, body TEXT NOT NULL, phase TEXT NOT NULL CHECK (phase IN ('planned','active','removing')));CREATE TABLE IF NOT EXISTS roles(singleton INTEGER PRIMARY KEY CHECK(singleton=1), plan TEXT NOT NULL, exec TEXT NOT NULL);`,
      );
      assets.writeAssetReceipt("created");
      this.db.exec(
        `CREATE TABLE IF NOT EXISTS agent_policy(singleton INTEGER PRIMARY KEY CHECK(singleton=1),body TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS main_agent(singleton INTEGER PRIMARY KEY CHECK(singleton=1),target TEXT NOT NULL);`,
      );
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  close() {
    this.db.close();
  }
  policy(next?: AgentPolicy): AgentPolicy {
    if (next) {
      if (!isAgentPolicy(next)) throw new ProviderFailure("provider_invalid");
      this.db
        .prepare("INSERT OR REPLACE INTO agent_policy VALUES(1,?)")
        .run(JSON.stringify(next));
    }
    const row = this.db
      .prepare("SELECT body FROM agent_policy WHERE singleton=1")
      .get();
    const current: unknown = row
      ? JSON.parse(text(row, "body"))
      : defaultPolicy;
    if (!isAgentPolicy(current)) throw new ProviderFailure("provider_storage");
    return current;
  }
  private rows() {
    return this.db
      .prepare("SELECT id,body,phase FROM connection ORDER BY rowid LIMIT 26")
      .all()
      .map((row) => {
        const provider: unknown = JSON.parse(text(row, "body"));
        if (!isProviderInfo(provider) || provider.id !== row.id)
          throw new ProviderFailure("provider_storage");
        return { provider, phase: text(row, "phase") };
      });
  }
  read(): ProviderSettings {
    const rows = this.rows();
    const roles = this.db
      .prepare("SELECT plan,exec FROM roles WHERE singleton=1")
      .get();
    const main = this.db
      .prepare("SELECT target FROM main_agent WHERE singleton=1")
      .get();
    const view = {
      ...(main ? { main: text(main, "target") } : {}),
      plan: roles?.plan ?? "",
      exec: roles?.exec ?? "",
      providers: rows
        .filter((r) => r.phase === "active")
        .map((r) => r.provider),
      pending: rows.some((r) => r.phase !== "active"),
    };
    if (!isProviderSettings(view))
      throw new ProviderFailure("provider_storage");
    return view;
  }
  main(target: string) {
    if (!mainRef(target)) throw new ProviderFailure("provider_invalid");
    this.db
      .prepare("INSERT OR REPLACE INTO main_agent VALUES(1,?)")
      .run(target);
  }
  roles(plan: string, exec: string) {
    this.db
      .prepare("INSERT OR REPLACE INTO roles VALUES(1,?,?)")
      .run(plan, exec);
  }
  key(provider: ProviderInfo) {
    try {
      return this.credentials.read(provider);
    } catch {
      throw new ProviderFailure("provider_vault");
    }
  }
  refresh(provider: ProviderInfo) {
    this.db
      .prepare("UPDATE connection SET body=? WHERE id=? AND phase='active'")
      .run(JSON.stringify(provider), provider.id);
  }
  remove(provider: ProviderInfo) {
    this.db
      .prepare("UPDATE connection SET phase='removing' WHERE id=?")
      .run(provider.id);
    try {
      this.credentials.remove(provider);
    } catch {
      throw new ProviderFailure("provider_cleanup");
    }
    this.db
      .prepare("DELETE FROM connection WHERE id=? AND phase='removing'")
      .run(provider.id);
  }
  cleanup() {
    for (const row of this.rows())
      if (row.phase !== "active") this.remove(row.provider);
  }
  replace(provider: ProviderInfo, key: string, old?: ProviderInfo) {
    let entry: Credential;
    try {
      entry = this.credentials.prepare(provider);
    } catch {
      throw new ProviderFailure("provider_vault");
    }
    this.db
      .prepare("INSERT INTO connection VALUES(?,?,'planned')")
      .run(provider.id, JSON.stringify(provider));
    try {
      this.credentials.create(entry, key);
    } catch {
      this.remove(provider);
      throw new ProviderFailure("provider_vault");
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (old)
        this.db
          .prepare("UPDATE connection SET phase='removing' WHERE id=?")
          .run(old.id);
      this.db
        .prepare("UPDATE connection SET phase='active' WHERE id=?")
        .run(provider.id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    if (old) this.remove(old);
  }
}
