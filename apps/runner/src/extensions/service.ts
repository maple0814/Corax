import { randomUUID } from "node:crypto";
import {
  builtinReviewSource,
  type ExtensionAction,
  type ExtensionCommand,
  type ExtensionControls,
  type ExtensionReport,
} from "@corax/protocol";
import { Journal } from "./journal.js";
import { McpRegistry } from "./mcp.js";
import { checklist, resolveSkill, uri } from "./skills.js";
function configure(
  action: ExtensionAction,
  current: ExtensionControls,
): ExtensionControls {
  switch (action) {
    case "enable":
    case "disable":
      return { skill: action === "enable", mcp: action === "enable" };
    case "enable-mcp":
    case "disable-mcp":
      return { ...current, mcp: action === "enable-mcp" };
    case "enable-skill":
    case "disable-skill":
      return { ...current, skill: action === "enable-skill" };
    default:
      throw new Error("unknown");
  }
}

export class Extensions {
  private db?: Journal;
  private clients?: McpRegistry;
  private pending?: Promise<ExtensionReport>;
  private blocked = false;
  private mcpCheckFailed = false;
  private ticket?: { id: string; digest: string };
  constructor(private path?: string) {
    if (path)
      try {
        this.db = new Journal(path);
        this.db.reconcile();
        this.clients = new McpRegistry(this.db);
      } catch {
        this.blocked = true;
      }
  }
  async manage(command: ExtensionCommand): Promise<ExtensionReport> {
    if (this.pending && command.action === "status") await this.pending;
    const problem = (
      result: "failed" | "unknown",
      invalid = false,
    ): ExtensionReport => ({
      state: "blocked",
      result,
      clients: this.clients?.size ?? 0,
      health: {
        status: "blocked",
        issues: [invalid ? "configuration_invalid" : "blocked"],
      },
    });
    if (!this.db || !this.clients || this.blocked)
      return problem("unknown", this.blocked);
    if (this.pending) return problem("failed");
    const task = this.apply(this.db, this.clients, command).catch(() =>
      problem("unknown", true),
    );
    if (command.action === "status") return task;
    this.pending = task;
    try {
      return await task;
    } finally {
      this.pending = undefined;
    }
  }
  private async apply(
    db: Journal,
    clients: McpRegistry,
    { action, ticket }: ExtensionCommand,
  ): Promise<ExtensionReport> {
    const snapshot = db.snapshot();
    const report = (result: ExtensionReport["result"]): ExtensionReport => {
      const current = db.snapshot();
      if (!current.controls.mcp) this.mcpCheckFailed = false;
      const response: ExtensionReport = {
        ...current,
        clients: clients.size,
        result,
      };
      if (this.mcpCheckFailed)
        response.health = { status: "attention", issues: ["mcp_check_failed"] };
      return response;
    };
    const failed = (): ExtensionReport => ({
      state: "blocked",
      result: "failed",
      clients: clients.size,
      health: { status: "blocked", issues: ["blocked"] },
    });
    if (action === "status") return report("ready");
    if (action === "plan") {
      if (snapshot.state === "absent") return failed();
      const id = randomUUID();
      this.ticket = { id, digest: db.token() };
      return { ...report("planned"), ticket: id };
    }
    const last = this.ticket;
    this.ticket = undefined;
    if (action === "uninstall") {
      if (!last || ticket !== last.id || last.digest !== db.token())
        return failed();
      await clients.shutdown();
      db.change("absent", last.digest);
      if (!db.verifyRemoved()) throw new Error("unknown");
      return report("removed");
    }
    if (action === "check-mcp") {
      if (!snapshot.controls.mcp) return failed();
      const id = randomUUID();
      try {
        await clients.read(id);
        this.mcpCheckFailed = false;
      } catch {
        this.mcpCheckFailed = true;
      } finally {
        await clients.disconnect(id);
      }
      return report(this.mcpCheckFailed ? "failed" : "checked");
    }
    if (action === "reload") {
      await clients.shutdown();
      return report("ready");
    }
    const next = configure(action, snapshot.controls);
    if (snapshot.controls.mcp && !next.mcp) {
      const before = db.token();
      await clients.shutdown();
      if (db.token() !== before) return failed();
    }
    db.change(next);
    return report("ready");
  }
  async context(
    session: string,
    text: string,
    source?: import("@corax/protocol").ManagedAgentProfile["reviewSource"],
  ) {
    if (!/^\s*\/skill(?:\s|$)/.test(text)) return;
    const name = /^\s*\/skill\s+([\w-]+)\s+\S/.exec(text)?.[1];
    if (
      name !== "review" ||
      this.pending ||
      this.blocked ||
      !this.clients ||
      !this.db
    )
      throw new Error("skill_missing");
    const { controls } = this.db.snapshot();
    if (!controls.skill || source === "off") throw new Error("skill_missing");
    const useMcp = controls.mcp && source !== "builtin";
    // An enabled MCP must supply the verified resource. A failed read rejects the turn.
    const body = useMcp ? await this.clients.read(session) : checklist;
    const current = this.db.snapshot().controls;
    if (!current.skill || current.mcp !== controls.mcp)
      throw new Error("skill_missing");
    const origin = useMcp ? uri : builtinReviewSource.provenance;
    return {
      ...(useMcp ? {} : { provenance: builtinReviewSource.provenance }),
      text: JSON.stringify(
        resolveSkill(name, [
          { scope: "builtin", origin, content: { name, body } },
        ]),
      ),
    };
  }
  async disconnect(id: string) {
    await this.clients?.disconnect(id);
  }
  resource(id: string) {
    return this.clients?.resource(id);
  }
  async control(id: string, generation: string, restart: boolean) {
    const entry = this.resource(id);
    if (
      !this.clients ||
      !this.db ||
      this.blocked ||
      this.pending ||
      entry?.state !== "idle" ||
      entry.generation !== generation
    )
      throw Error("binding_changed");
    const current = this.db.token();
    await this.clients.disconnect(id);
    if (!restart) return;
    if (
      this.pending ||
      current !== this.db.token() ||
      !this.db.snapshot().controls.mcp
    )
      throw Error("binding_changed");
    try {
      await this.clients.read(id);
      this.mcpCheckFailed = false;
    } catch (error) {
      this.mcpCheckFailed = true;
      throw error;
    }
  }
  runtimeStatus(sessionId: string) {
    let blocked = this.blocked;
    if (!blocked && this.db) {
      try {
        this.db.snapshot();
      } catch {
        blocked = true;
      }
    }
    return {
      mcpSessions: Number(this.clients?.hasSession(sessionId) ?? false),
      blocked,
    };
  }
  async drain() {
    await this.pending;
    await this.clients?.shutdown();
  }
  close() {
    this.db?.close();
    this.db = undefined;
  }
}
