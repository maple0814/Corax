import { randomUUID } from "node:crypto";
import type { ExtensionCommand, ExtensionReport } from "@corax/protocol";
import { Journal } from "./journal.js";
import { McpRegistry } from "./mcp.js";
import { resolveSkill, uri } from "./skills.js";
export class Extensions {
  private db?: Journal;
  private clients?: McpRegistry;
  private busy = false;
  private blocked = false;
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
  async manage({ action, ticket }: ExtensionCommand): Promise<ExtensionReport> {
    const db = this.db,
      clients = this.clients;
    const problem = (result: "failed" | "unknown"): ExtensionReport => ({
      state: "blocked",
      result,
      clients: clients?.size ?? 0,
    });
    if (!db || !clients || this.blocked) return problem("unknown");
    if (this.busy) return problem("failed");
    this.busy = true;
    try {
      const state = db.status();
      if (action === "plan") {
        const id = randomUUID();
        this.ticket = { id, digest: db.token() };
        return { state, clients: clients.size, ticket: id, result: "planned" };
      }
      if (action !== "status") {
        const last = this.ticket;
        this.ticket = undefined;
        if (
          action === "uninstall" &&
          (!last || ticket !== last.id || last.digest !== db.token())
        )
          return problem("failed");
        await clients.shutdown();
        if (action === "uninstall") {
          db.change("absent", last!.digest);
          if (!db.verifyRemoved()) return problem("unknown");
        } else if (action === "disable") {
          if (state !== "absent") db.change("disabled");
        } else db.change("active");
      }
      return {
        state: db.status(),
        clients: clients.size,
        result: action === "uninstall" ? "removed" : "ready",
      };
    } catch {
      return problem("unknown");
    } finally {
      this.busy = false;
    }
  }
  async context(session: string, text: string) {
    if (!/^\s*\/skill(?:\s|$)/.test(text)) return;
    const name = /^\s*\/skill\s+([\w-]+)\s+\S/.exec(text)?.[1];
    if (
      name !== "review" ||
      this.busy ||
      this.blocked ||
      !this.clients ||
      this.db?.status() !== "active"
    )
      throw new Error("skill_missing");
    const body = await this.clients.read(session);
    return {
      text: JSON.stringify(
        resolveSkill(name, [
          { scope: "builtin", origin: uri, content: { name, body } },
        ]),
      ),
    };
  }
  async disconnect(id: string) {
    await this.clients?.disconnect(id);
  }
  async drain() {
    await this.clients?.shutdown();
  }
  close() {
    this.db?.close();
    this.db = undefined;
  }
}
