import { DatabaseSync } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { realpathSync } from "node:fs";
import {
  CORAX_VERSION,
  record,
  planId,
  type ExtensionControls,
} from "@corax/protocol";
import { DatabaseAssets } from "../persistence/database-assets.js";
import { checklist, uri } from "./skills.js";
export const policy = createHash("sha256")
  .update(uri + checklist + "stdio:read:1")
  .digest("hex");
// Coupled settings keep the original byte representation and removal digest.
function reviewConfig(marker: string, { skill, mcp }: ExtensionControls) {
  return JSON.stringify({
    marker,
    policy,
    enabled: skill || mcp,
    ...(skill === mcp ? {} : { only: skill ? "skill" : "mcp" }),
  });
}
export function absent(pid: number) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH";
  }
}
export class Journal {
  readonly db: DatabaseSync;
  readonly cwd: string;
  constructor(history: string) {
    const path = join(dirname(history), "extensions", "registry.sqlite");
    const assets = new DatabaseAssets(path);
    this.cwd = realpathSync(dirname(path));
    this.db = new DatabaseSync(path);
    try {
      this.db.exec(
        `PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS config(name TEXT PRIMARY KEY,body TEXT NOT NULL);CREATE TABLE IF NOT EXISTS manifest(id TEXT PRIMARY KEY,kind TEXT NOT NULL,phase TEXT NOT NULL,identity TEXT NOT NULL,pid INTEGER,receipt TEXT NOT NULL);CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY,id TEXT,phase TEXT,at INTEGER,evidence TEXT)`,
      );
      assets.writeAssetReceipt("created");
    } catch (e) {
      this.db.close();
      throw e;
    }
  }
  transaction<T>(f: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = f();
      this.db.exec("COMMIT");
      return value;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  private log(id: string, phase: string, evidence: string) {
    this.db
      .prepare("INSERT INTO journal(id,phase,at,evidence) VALUES(?,?,?,?)")
      .run(id, phase, Date.now(), evidence);
  }
  intent(kind: "skill" | "stdio", session = "") {
    const id = randomUUID();
    const locator =
      kind === "skill" ? uri : `review:${session}:checklist:${policy}`;
    const receipt = JSON.stringify({
      id,
      kind,
      plugin: "review",
      version: "1",
      scope: "app",
      locator,
      owner: "corax_owned",
      createdBy: "corax/" + CORAX_VERSION,
      createdAt: Date.now(),
      intentId: id,
      expectedIdentity: policy,
      permissions: ["read"],
      dependencies: kind === "stdio" ? ["review"] : [],
      cleanup: kind === "stdio" ? "close" : "unregister",
      secretBearing: false,
      userData: false,
      receiptPath: "manifest:" + id,
      parentPid: process.pid,
      cwd: this.cwd,
      executable: realpathSync(process.execPath),
      runtime: process.version,
    });
    this.transaction(() => {
      this.db
        .prepare(`INSERT INTO manifest VALUES(?,?,'planned',?,NULL,?)`)
        .run(id, kind, policy, receipt);
      this.log(id, "planned", receipt);
    });
    return id;
  }
  mark(id: string, phase: string, pid?: number) {
    this.transaction(() => {
      if (
        this.db
          .prepare(
            "UPDATE manifest SET phase=?,pid=COALESCE(?,pid) WHERE id=? AND identity=?",
          )
          .run(phase, pid ?? null, id, policy).changes !== 1
      )
        throw new Error("identity");
      this.log(id, phase, JSON.stringify({ pid: pid ?? null, at: Date.now() }));
    });
  }
  private rows() {
    return this.db
      .prepare(
        `SELECT m.*,j.evidence FROM manifest m LEFT JOIN journal j ON j.id=m.id AND j.phase='planned' WHERE m.phase!='removed'`,
      )
      .all()
      .map((row) => {
        const x: unknown = JSON.parse(String(row.receipt));
        if (
          !record(x) ||
          row.receipt !== row.evidence ||
          x.cwd !== this.cwd ||
          x.id !== row.id ||
          !planId(x.id) ||
          x.intentId !== x.id ||
          x.kind !== row.kind ||
          x.plugin !== "review" ||
          x.version !== "1" ||
          x.owner !== "corax_owned" ||
          x.expectedIdentity !== policy ||
          row.identity !== policy ||
          !["skill", "stdio"].includes(String(row.kind)) ||
          !["planned", "active", "disabled", "draining", "failed"].includes(
            String(row.phase),
          ) ||
          (row.kind === "stdio" &&
            (typeof x.locator !== "string" ||
              !x.locator.startsWith("review:") ||
              !x.locator.endsWith(":checklist:" + policy) ||
              (row.phase !== "planned" &&
                (!Number.isSafeInteger(row.pid) || Number(row.pid) <= 1)))) ||
          (row.kind === "skill" && x.locator !== uri)
        )
          throw new Error("unknown");
        return {
          id: x.id,
          phase: String(row.phase),
          kind: String(row.kind),
          pid: row.pid,
        };
      });
  }
  reconcile() {
    for (const row of this.rows()) {
      if (row.kind === "stdio") {
        if (
          row.pid !== null &&
          (!Number.isSafeInteger(row.pid) ||
            Number(row.pid) <= 1 ||
            !absent(Number(row.pid)))
        )
          throw new Error("unknown");
        this.mark(row.id, "removed");
      } else if (row.phase === "planned" && !this.config())
        this.mark(row.id, "removed");
    }
    return this.status();
  }
  private config() {
    return this.db.prepare("SELECT body FROM config WHERE name='review'").get()
      ?.body;
  }
  snapshot() {
    const skills = this.rows().filter((x) => x.kind === "skill");
    const config = this.config();
    const off = { skill: false, mcp: false };
    if (!skills.length && config === undefined)
      return { state: "absent" as const, controls: off };
    const row = skills[0];
    if (skills.length !== 1) throw new Error("unknown");
    if (row.phase === "disabled" && config === reviewConfig(row.id, off))
      return { state: "disabled" as const, controls: off };
    if (row.phase === "active") {
      for (const controls of [
        { skill: true, mcp: true },
        { skill: true, mcp: false },
        { skill: false, mcp: true },
      ])
        if (config === reviewConfig(row.id, controls))
          return { state: "active" as const, controls };
    }
    throw new Error("unknown");
  }
  status() {
    return this.snapshot().state;
  }
  token() {
    this.status();
    return createHash("sha256").update(String(this.config())).digest("hex");
  }
  change(
    target: "active" | "disabled" | "absent" | ExtensionControls,
    token?: string,
  ) {
    const { state, controls: previous } = this.snapshot();
    const controls =
      typeof target === "object"
        ? target
        : {
            skill: target === "active",
            mcp: target === "active",
          };
    const to =
      target === "absent"
        ? "absent"
        : controls.skill || controls.mcp
          ? "active"
          : "disabled";
    if (
      to !== "absent" &&
      previous.skill === controls.skill &&
      previous.mcp === controls.mcp
    )
      return;
    if (state === "absent" && to === "absent") return;
    const id =
      state === "absent"
        ? this.intent("skill")
        : this.rows().find((x) => x.kind === "skill")!.id;
    this.transaction(() => {
      if (!controls.mcp && this.rows().some((x) => x.kind === "stdio"))
        throw new Error("busy");
      if (
        state !== "absent" &&
        (this.status() !== state ||
          this.config() !== reviewConfig(id, previous))
      )
        throw new Error("changed");
      if (to === "absent" && token !== this.token()) throw new Error("changed");
      this.log(id, "draining", state);
      if (to === "absent")
        this.db.prepare("DELETE FROM config WHERE name='review'").run();
      else if (state === "absent")
        this.db
          .prepare("INSERT INTO config VALUES('review',?)")
          .run(reviewConfig(id, controls));
      else
        this.db
          .prepare("UPDATE config SET body=? WHERE name='review'")
          .run(reviewConfig(id, controls));
      const phase = to === "absent" ? "removed" : to;
      this.db.prepare("UPDATE manifest SET phase=? WHERE id=?").run(phase, id);
      this.log(
        id,
        phase,
        to === "absent" ? policy : reviewConfig(id, controls),
      );
      if (
        this.status() !== to ||
        (to !== "absent" && this.config() !== reviewConfig(id, controls))
      )
        throw new Error("verify");
    });
  }
  verifyRemoved() {
    return (
      !this.db.prepare(`SELECT 1 FROM manifest WHERE phase!='removed'`).get() &&
      !this.db.prepare(`SELECT 1 FROM config WHERE name='review'`).get()
    );
  }
  close() {
    this.db.close();
  }
}
