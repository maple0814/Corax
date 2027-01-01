import { randomUUID as generationId } from "node:crypto";
import { safeToolText } from "./output-policy.js";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { record, CORAX_VERSION } from "@corax/protocol";
import { checklist, uri } from "./skills.js";
import { Journal, absent } from "./journal.js";
const version = "2025-06-18";
// Fixed resource server, no user strings are executable or interpolated into this program.
const server = `const input=require('node:readline').createInterface({input:process.stdin});let phase=0;
input.on('line',line=>{try{if(line.length>4096)process.exit(2);const {id,jsonrpc,method,params}=JSON.parse(line);if(jsonrpc!=='2.0')process.exit(2);let result;
if(phase===0&&method==='initialize'&&params.protocolVersion==='2025-06-18'){phase=1;result={protocolVersion:'2025-06-18',capabilities:{resources:{}},serverInfo:{name:'review',version:'1'}}}
else if(phase===1&&method==='notifications/initialized'){phase=2;return}
else if(phase===2&&method==='resources/read'&&params.uri==='corax://review/checklist')result={contents:[{uri:params.uri,mimeType:'text/plain',text:process.argv[1]}]};
else if(phase===2&&method==='resources/list')result={resources:[{uri:'corax://review/checklist',name:'review'}]};else process.exit(2);
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\\n')}catch{process.exit(2)}});input.on('close',()=>process.exit(0))`;
export function environment(): NodeJS.ProcessEnv {
  return process.platform === "win32"
    ? { SystemRoot: process.env.SystemRoot }
    : { LANG: "C" };
}
class Client {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly id: string;
  private serial = 0;
  private buffer = "";
  private timer?: NodeJS.Timeout;
  private pending?: {
    resolve: (v: unknown) => void;
    reject: (e: Error) => void;
  };
  private done?: Promise<void>;
  private readonly startedAt = Date.now();
  private generation = generationId();
  private expiresAt?: number;
  private failed = false;
  resource(): import("@corax/protocol").RuntimeResource {
    const state = this.failed
      ? "blocked"
      : this.done
        ? "closing"
        : this.expiresAt === undefined
          ? "running"
          : "idle";
    return {
      kind: "mcp",
      generation: this.generation,
      startedAt: this.startedAt,
      state,
      ...(state === "idle" ? { expiresAt: this.expiresAt } : {}),
    };
  }
  constructor(
    private ledger: Journal,
    session: string,
    private release: () => void,
    private idle: number,
  ) {
    this.id = ledger.intent("stdio", session);
    this.child = spawn(process.execPath, ["-e", server, checklist], {
      cwd: ledger.cwd,
      env: environment(),
      stdio: "pipe",
      windowsHide: true,
    });
    const fail = () => void this.close().catch(() => {});
    this.child.on("error", fail).on("close", fail);
    this.child.stdin.on("error", fail);
    this.child.stderr.resume();
    this.child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      this.buffer += chunk;
      if (this.buffer.length > 8192) return fail();
      if (!this.buffer.endsWith("\n")) return;
      try {
        const x: unknown = JSON.parse(this.buffer);
        this.buffer = "";
        if (
          !record(x) ||
          x.jsonrpc !== "2.0" ||
          x.id !== this.serial ||
          !this.pending ||
          !record(x.result) ||
          "error" in x
        )
          return fail();
        const pending = this.pending;
        this.pending = undefined;
        clearTimeout(this.timer);
        pending.resolve(x.result);
      } catch {
        fail();
      }
    });
    try {
      if (!this.child.pid) throw new Error("mcp_start");
      ledger.mark(this.id, "active", this.child.pid);
    } catch (e) {
      this.child.stdin.end();
      throw e;
    }
  }
  private request(method: string, params: object) {
    if (this.done || this.pending) throw new Error("mcp_busy");
    clearTimeout(this.timer);
    return new Promise<unknown>((resolve, reject) => {
      this.pending = { resolve, reject };
      this.timer = setTimeout(() => void this.close().catch(() => {}), 3000);
      this.child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id: ++this.serial, method, params }) +
          "\n",
      );
    });
  }
  async read() {
    if (this.done) throw Error("mcp_closed");
    this.expiresAt = undefined;
    this.generation = generationId();
    if (!this.serial) {
      const x = await this.request("initialize", {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: "Corax", version: CORAX_VERSION },
      });
      if (
        !record(x) ||
        x.protocolVersion !== version ||
        !record(x.capabilities) ||
        !record(x.capabilities.resources) ||
        !record(x.serverInfo) ||
        x.serverInfo.name !== "review" ||
        x.serverInfo.version !== "1"
      )
        throw new Error("mcp_protocol");
      this.child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }) + "\n",
      );
    }
    const x = await this.request("resources/read", { uri });
    if (
      !record(x) ||
      !Array.isArray(x.contents) ||
      x.contents.length !== 1 ||
      !record(x.contents[0]) ||
      x.contents[0].uri !== uri ||
      x.contents[0].mimeType !== "text/plain" ||
      x.contents[0].text !== checklist
    )
      throw new Error("mcp_invalid");
    this.expiresAt = Date.now() + this.idle;
    this.timer = setTimeout(() => void this.close().catch(() => {}), this.idle);
    return safeToolText(x.contents[0].text);
  }
  close() {
    return (this.done ??= this.stop().catch((error) => {
      this.failed = true;
      throw error;
    }));
  }
  private async stop() {
    clearTimeout(this.timer);
    this.pending?.reject(new Error("mcp_closed"));
    this.pending = undefined;
    const child = this.child;
    const exited = () => child.signalCode !== null || child.exitCode !== null;
    try {
      this.ledger.mark(this.id, "draining");
    } finally {
      child.stdin.end();
    }
    for (const signal of ["SIGTERM", "SIGKILL", null] as const) {
      if (exited()) break;
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(t);
          child.off("close", finish);
          resolve();
        };
        const t = setTimeout(finish, 600);
        child.once("close", finish);
      });
      if (!exited() && signal && child.pid) child.kill(signal);
    }
    if (child.pid && (!exited() || !absent(child.pid))) {
      this.ledger.mark(this.id, "failed");
      throw new Error("mcp_retained");
    }
    this.ledger.mark(this.id, "removed");
    this.release();
  }
}
export class McpRegistry {
  private clients = new Map<string, Client>();
  constructor(
    private ledger: Journal,
    private idle = 30000,
  ) {}
  get size() {
    return this.clients.size;
  }
  resource(id: string) {
    return this.clients.get(id)?.resource();
  }
  hasSession(id: string) {
    return this.clients.has(id);
  }
  async read(id: string) {
    let client = this.clients.get(id);
    if (!client) {
      if (this.clients.size >= 32) throw new Error("mcp_busy");
      client = new Client(
        this.ledger,
        id,
        () => {
          if (this.clients.get(id) === client) this.clients.delete(id);
        },
        this.idle,
      );
      this.clients.set(id, client);
    }
    try {
      return await client.read();
    } catch (e) {
      await client.close();
      throw e;
    }
  }
  async disconnect(id: string) {
    await this.clients.get(id)?.close();
  }
  async shutdown() {
    await Promise.all([...this.clients.values()].map((x) => x.close()));
  }
}
