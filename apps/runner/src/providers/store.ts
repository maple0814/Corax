import { isManagedSettings, type ManagedSettings } from "@corax/protocol";
import { validateManagedChange } from "./managed.js";
import {
  type ModelCheck,
  type RoutingCommand,
  remoteModel,
} from "@corax/protocol";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import {
  mainRef,
  isAgentPolicy,
  defaultPolicy,
  type AgentPolicy,
  isProviderInfo,
  isLocalProviderInfo,
  isProviderSettings,
  type ProviderSettings,
  type ProviderInfo,
  type LocalProviderInfo,
  type ModelAgentId,
} from "@corax/protocol";
import { DatabaseAssets } from "../persistence/database-assets.js";
import { text } from "../persistence/sqlite-values.js";
import { Credentials, type Credential, type Vault } from "./credentials.js";
import { ProviderFailure } from "./compatible.js";
import { ChannelStore } from "../channels/store.js";
export class ProviderStore {
  private readonly channelStore: () => ChannelStore;
  channels() {
    return this.channelStore();
  }
  private readonly db: DatabaseSync;
  private readonly credentials: Credentials;
  constructor(history: string, vault: Vault, databasePath?: string) {
    const path =
      databasePath ?? join(dirname(history), "providers", "settings.sqlite");
    const assets = new DatabaseAssets(path);
    this.credentials = new Credentials(path, vault);
    this.db = new DatabaseSync(path);
    this.channelStore = () => new ChannelStore(this.db, path, vault);
    try {
      this.db.exec(
        `PRAGMA busy_timeout=2000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS model_intent(request TEXT PRIMARY KEY,connection_id TEXT NOT NULL,model TEXT NOT NULL,revision TEXT NOT NULL); CREATE TABLE IF NOT EXISTS model_routing(id TEXT PRIMARY KEY,body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS connection(id TEXT PRIMARY KEY, body TEXT NOT NULL, phase TEXT NOT NULL CHECK (phase IN ('planned','active','removing')));CREATE TABLE IF NOT EXISTS roles(singleton INTEGER PRIMARY KEY CHECK(singleton=1), plan TEXT NOT NULL, exec TEXT NOT NULL);`,
      );
      this.db.exec(
        `CREATE TABLE IF NOT EXISTS model_check_lease (connection_id TEXT PRIMARY KEY, request TEXT NOT NULL, expires INTEGER NOT NULL);`,
      );
      assets.writeAssetReceipt("created");
      this.db.exec(
        `CREATE TABLE IF NOT EXISTS agent_policy(singleton INTEGER PRIMARY KEY CHECK(singleton=1),body TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS main_agent(singleton INTEGER PRIMARY KEY CHECK(singleton=1),target TEXT NOT NULL);`,
      );
      this.db.exec(
        `CREATE TABLE IF NOT EXISTS local_provider(singleton INTEGER PRIMARY KEY CHECK(singleton=1),body TEXT NOT NULL);`,
      );
      this.db.exec(
        `CREATE TABLE IF NOT EXISTS managed_agents(singleton INTEGER PRIMARY KEY CHECK(singleton=1),body TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS local_providers(singleton INTEGER PRIMARY KEY CHECK(singleton=1),body TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS default_native_model(singleton INTEGER PRIMARY KEY CHECK(singleton=1),model TEXT NOT NULL);`,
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
        const routingRow = this.db
          .prepare("SELECT body FROM model_routing WHERE id=?")
          .get(provider.id);
        const routing: unknown = routingRow
          ? JSON.parse(text(routingRow, "body"))
          : { version: 1, revision: provider.id, checks: [] };
        const current = { ...provider, routing };
        if (!isProviderInfo(current))
          throw new ProviderFailure("provider_storage");
        return { provider: current, phase: text(row, "phase") };
      });
  }
  managed(): ManagedSettings | undefined {
    const row = this.db
      .prepare("SELECT body FROM managed_agents WHERE singleton=1")
      .get();
    if (!row) return;
    const value: unknown = JSON.parse(text(row, "body"));
    if (!isManagedSettings(value) || !value.revision)
      throw new ProviderFailure("provider_storage");
    return value;
  }
  updateManaged(settings: ManagedSettings, known: (target: string) => boolean) {
    this.transaction(() => {
      const current = this.managed();
      const next = validateManagedChange(settings, current, known);
      this.db
        .prepare("INSERT OR REPLACE INTO managed_agents VALUES(1,?)")
        .run(JSON.stringify(next));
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
    const native = this.db
      .prepare("SELECT model FROM default_native_model WHERE singleton=1")
      .get();
    const localRow = this.db
      .prepare("SELECT body FROM local_provider WHERE singleton=1")
      .get();
    const local = localRow
      ? (JSON.parse(text(localRow, "body")) as unknown)
      : undefined;
    if (local !== undefined && !isLocalProviderInfo(local))
      throw new ProviderFailure("provider_storage");
    const localsRow = this.db
      .prepare("SELECT body FROM local_providers WHERE singleton=1")
      .get();
    const storedLocals: unknown = localsRow
      ? JSON.parse(text(localsRow, "body"))
      : undefined;
    if (
      storedLocals !== undefined &&
      (!Array.isArray(storedLocals) ||
        storedLocals.length === 0 ||
        storedLocals.length > 8 ||
        !storedLocals.every(isLocalProviderInfo))
    )
      throw new ProviderFailure("provider_storage");
    const localProviders = (storedLocals ?? (local ? [local] : undefined)) as
      LocalProviderInfo[] | undefined;
    const managed = this.managed();
    const view = {
      ...(managed ? { managed } : {}),
      ...(main ? { main: text(main, "target") } : {}),
      ...(native ? { nativeModel: text(native, "model") } : {}),
      ...(local ? { local } : {}),
      ...(localProviders ? { localProviders } : {}),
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
  main(target: string, nativeModel?: string) {
    if (!mainRef(target)) throw new ProviderFailure("provider_invalid");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (
        nativeModel !== undefined &&
        (target !== "codex" ||
          !this.read().localProviders?.some(
            (p) => p.id === "codex" && p.models.includes(nativeModel),
          ))
      )
        throw new ProviderFailure("model_not_available");
      this.db
        .prepare("INSERT OR REPLACE INTO main_agent VALUES(1,?)")
        .run(target);
      if (nativeModel !== undefined)
        this.db
          .prepare("INSERT OR REPLACE INTO default_native_model VALUES(1,?)")
          .run(nativeModel);
      else this.db.exec("DELETE FROM default_native_model WHERE singleton=1");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  roles(plan: string, exec: string) {
    this.db
      .prepare("INSERT OR REPLACE INTO roles VALUES(1,?,?)")
      .run(plan, exec);
  }
  classify(provider: ProviderInfo, model: string, agentId: ModelAgentId) {
    const next = {
      ...provider,
      modelAgents: {
        ...(provider.modelAgents ?? {}),
        [model]: {
          agentId,
          source: "user" as const,
          status: "confirmed" as const,
        },
      },
    };
    this.refresh(next, provider);
  }
  local(provider: LocalProviderInfo) {
    this.localProviders([provider]);
  }
  localProviders(providers: readonly LocalProviderInfo[]) {
    if (
      providers.length === 0 ||
      providers.length > 8 ||
      !providers.every(isLocalProviderInfo) ||
      new Set(providers.map((provider) => provider.id)).size !==
        providers.length
    )
      throw new ProviderFailure("provider_invalid");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("INSERT OR REPLACE INTO local_providers VALUES(1,?)")
        .run(JSON.stringify(providers));
      const codex = providers.find((provider) => provider.id === "codex");
      if (codex)
        this.db
          .prepare("INSERT OR REPLACE INTO local_provider VALUES(1,?)")
          .run(JSON.stringify(codex));
      else this.db.exec("DELETE FROM local_provider WHERE singleton=1");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  key(provider: ProviderInfo) {
    try {
      return this.credentials.read(provider);
    } catch {
      throw new ProviderFailure("provider_vault");
    }
  }
  private transaction<T>(write: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = write();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  private unique(provider: ProviderInfo, old?: ProviderInfo) {
    const rows = this.rows();
    if (
      old &&
      this.db
        .prepare(
          "SELECT 1 FROM model_check_lease WHERE connection_id=? AND expires>?",
        )
        .get(old.id, Date.now())
    )
      throw new ProviderFailure("provider_busy");
    if (
      rows.some(
        (r) =>
          r.phase !== "removing" &&
          r.provider.id !== old?.id &&
          r.provider.name.toLowerCase() === provider.name.toLowerCase(),
      )
    )
      throw new ProviderFailure("provider_duplicate");
    if (
      old &&
      !rows.some(
        (r) =>
          r.phase === "active" &&
          JSON.stringify(r.provider) === JSON.stringify(old),
      )
    )
      throw new ProviderFailure("binding_changed");
  }
  private saveRouting(provider: ProviderInfo) {
    if (provider.routing)
      this.db.prepare("INSERT OR REPLACE INTO model_routing VALUES(?,?)").run(
        provider.id,
        JSON.stringify({
          ...provider.routing,
          available: undefined,
          codexProfile: undefined,
          claudeProfile: undefined,
          geminiProfile: undefined,
          grokProfile: undefined,
          antigravityProfile: undefined,
        }),
      );
  }
  refresh(provider: ProviderInfo, old?: ProviderInfo) {
    this.transaction(() => {
      const previous =
        old ?? this.read().providers.find((p) => p.id === provider.id);
      if (!previous) throw new ProviderFailure("provider_missing");
      this.unique(provider, previous);
      this.db
        .prepare("UPDATE connection SET body=? WHERE id=? AND phase='active'")
        .run(JSON.stringify({ ...provider, routing: undefined }), provider.id);
      this.saveRouting(provider);
    });
  }
  updateCheck(
    provider: ProviderInfo,
    cmd: RoutingCommand,
    check?: ModelCheck,
    finish = false,
  ) {
    return this.transaction(() => {
      const current = this.read().providers.find((p) => p.id === provider.id);
      if (!current?.routing || current.routing.revision !== cmd.revision)
        throw new ProviderFailure("provider_discovery_expired");
      const prior = current.routing.checks.find((c) => c.model === cmd.model);
      if (finish) {
        this.db
          .prepare(
            "DELETE FROM model_check_lease WHERE connection_id=? AND request=?",
          )
          .run(cmd.id, cmd.requestId);
        if (prior?.requestId !== cmd.requestId || prior.status !== "unknown")
          throw new ProviderFailure("binding_changed");
      } else {
        const inserted = this.db
          .prepare("INSERT OR IGNORE INTO model_intent VALUES(?,?,?,?)")
          .run(cmd.requestId, cmd.id, cmd.model, cmd.revision);
        if (!inserted.changes) {
          if (prior?.requestId === cmd.requestId) return false;
          throw new ProviderFailure("binding_changed");
        }
        if (
          prior?.requestId !==
          provider.routing?.checks.find((c) => c.model === cmd.model)?.requestId
        )
          throw new ProviderFailure("binding_changed");
        const now = Date.now();
        this.db
          .prepare(
            "DELETE FROM model_check_lease WHERE connection_id=? AND expires<=?",
          )
          .run(cmd.id, now);
        if (
          this.db
            .prepare("SELECT 1 FROM model_check_lease WHERE connection_id=?")
            .get(cmd.id)
        )
          throw new ProviderFailure("provider_busy");
        if (check)
          this.db
            .prepare("INSERT INTO model_check_lease VALUES (?,?,?)")
            .run(cmd.id, cmd.requestId, now + 30000);
        const state = this.read();
        if (
          !check &&
          [state.main, state.plan, state.exec].some(
            (ref) =>
              ref?.startsWith("remote:" + provider.id + ":") &&
              remoteModel(ref) === cmd.model,
          )
        )
          throw new ProviderFailure("provider_bound");
      }
      const checks = current.routing.checks.filter(
        (c) => c.model !== cmd.model,
      );
      if (check) checks.push(check);
      const next = { ...current, routing: { ...current.routing, checks } };
      if (!isProviderInfo(next)) throw new ProviderFailure("provider_limit");
      this.saveRouting(next);
      return true;
    });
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
      .prepare("DELETE FROM model_check_lease WHERE connection_id=?")
      .run(provider.id);
    this.db.prepare("DELETE FROM model_routing WHERE id=?").run(provider.id);
    this.db
      .prepare("DELETE FROM model_intent WHERE connection_id=?")
      .run(provider.id);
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
    this.transaction(() => {
      this.unique(provider, old);
      const state = this.read();
      if (state.pending) throw new ProviderFailure("provider_busy");
      if (!old && state.providers.length >= 12)
        throw new ProviderFailure("provider_limit");
      this.db
        .prepare("INSERT INTO connection VALUES(?,?,'planned')")
        .run(provider.id, JSON.stringify({ ...provider, routing: undefined }));
      this.saveRouting(provider);
    });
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
