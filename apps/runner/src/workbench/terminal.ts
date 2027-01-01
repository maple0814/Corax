import { randomUUID } from "node:crypto";
import {
  spawn,
  spawnSync,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { realpathSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { TerminalTab, Editor, StudioResult } from "@corax/protocol";
import {
  captureGroup,
  stopProcessTree,
  type AppServerIdentity,
  resolveExecutable,
} from "../codex/process-tree.js";
import { redactSensitiveText } from "../security/redaction.js";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";
import type { DeskRecords } from "../persistence/desk-records.js";
import { entry } from "./files.js";
import { hash } from "./git.js";
const windows = process.platform === "win32";
function environment() {
  const env: NodeJS.ProcessEnv = { TERM: "dumb", NO_COLOR: "1" };
  for (const k of [
    "PATH",
    "SystemRoot",
    "COMSPEC",
    "PATHEXT",
    "HOME",
    "USERPROFILE",
    "LANG",
    "TMPDIR",
    "TMP",
    "TEMP",
    "APPDATA",
    "LOCALAPPDATA",
  ])
    if (process.env[k]) env[k] = process.env[k];
  return env;
}
type Process = {
  child: ChildProcessWithoutNullStreams;
  identity: AppServerIdentity;
  settle: ReturnType<NonNullable<RunnerAssetRegistry["planTerminal"]>>;
  ending?: Promise<void>;
  retain?: boolean;
};
type Tab = { slot: number; row: TerminalTab; proc?: Process };
function shell() {
  return realpathSync(
    windows
      ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe")
      : process.platform === "darwin"
        ? "/bin/zsh"
        : "/bin/sh",
  );
}
export class Terminals {
  private tabs = new Map<string, Tab>();
  private closing = false;
  private pending?: {
    at: number;
    proposal: Extract<StudioResult, { kind: "prepareShell" }>;
    previous?: Tab;
  };
  constructor(
    private root: string,
    private assets?: RunnerAssetRegistry,
  ) {}
  list(metadataOnly = false) {
    return [...this.tabs.values()].map(({ row }) => ({
      ...row,
      output: metadataOnly ? "" : redactSensitiveText(row.output, 16384),
    }));
  }
  prepare(tab: string, command: string) {
    const previous = this.tabs.get(tab);
    if (
      this.closing ||
      !this.assets?.planTerminal ||
      realpathSync(this.root) !== this.root
    )
      throw Error("desk_unavailable");
    if ((tab && !previous) || previous?.proc) throw Error("desk_conflict");
    if (!tab && this.tabs.size >= 6) throw Error("desk_limit");
    if (redactSensitiveText(command) !== command) throw Error("desk_scope");
    const proposal = {
      kind: "prepareShell" as const,
      ticket: randomUUID(),
      cwd: this.root,
      shell: shell(),
      command,
      tab: tab || randomUUID(),
    };
    this.pending = { at: Date.now(), proposal: { ...proposal }, previous };
    return proposal;
  }
  run(ticket: string, db: DeskRecords) {
    const intent = this.pending;
    this.pending = undefined;
    if (
      !intent ||
      this.closing ||
      ticket !== intent.proposal.ticket ||
      Date.now() - intent.at > 90000 ||
      !this.assets?.planTerminal
    )
      throw Error("desk_conflict");
    const { tab: id, command, cwd, shell: exe } = intent.proposal;
    if (
      realpathSync(this.root) !== cwd ||
      shell() !== exe ||
      this.tabs.get(id) !== intent.previous ||
      intent.previous?.proc
    )
      throw Error("desk_conflict");
    const slot =
      intent.previous?.slot ??
      [0, 1, 2, 3, 4, 5].find(
        (i) => ![...this.tabs.values()].some((t) => t.slot === i),
      );
    if (slot === undefined) throw Error("desk_limit");
    const receipt = {
      cwd,
      exe,
      id,
      ticket,
      digest: hash(JSON.stringify(intent.proposal)),
      approved: Date.now(),
    };
    const key = "terminal:" + ticket;
    db.set("repository", key, receipt, 0);
    if (db.get("repository", key)?.digest !== receipt.digest)
      throw Error("desk_conflict");
    const settle = this.assets.planTerminal(slot, exe);
    const row: TerminalTab = {
      generation: ticket,
      startedAt: receipt.approved,
      id,
      command,
      state: "running",
      exit: null,
      output: intent.previous?.row.output ?? "",
      cut: intent.previous?.row.cut ?? false,
    };
    const tab: Tab = { slot, row };
    this.tabs.set(id, tab);
    const append = (data: string) => {
      const all =
        row.output + stripVTControlCharacters(data).replaceAll("\0", "");
      row.cut ||= all.length > 16384;
      row.output = all.slice(-16384);
    };
    append(`\n$ ${command}\n`);
    const child = spawn(
      exe,
      windows
        ? ["/d", "/s", "/c", command]
        : ["-c", command + '\nstatus_code=$?; wait; exit "$status_code"'],
      {
        cwd,
        detached: !windows,
        windowsHide: true,
        shell: false,
        env: environment(),
        stdio: "pipe",
      },
    );
    child.on("error", () => {
      row.state = "unknown";
    });
    child.stdin.on("error", () => {});
    child.stdin.end();
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", append);
    }
    if (!child.pid) {
      row.state = "unknown";
      settle("removed", { pid: null });
      throw Error("desk_unavailable");
    }
    const identity = {
      pid: child.pid,
      parentPid: process.pid,
      processGroupId: windows ? null : child.pid,
      cwd,
      executable: exe,
      startedAt: new Date().toISOString(),
      version: "1",
    };
    const proc: Process = { child, identity, settle };
    tab.proc = proc;
    child.once("close", (code) => {
      if (proc.ending || proc.retain) return;
      proc.ending = stopProcessTree(child, identity, []).then((ok) => {
        proc.retain = !ok;
        row.exit = code;
        row.state = ok && code !== null ? "ended" : "unknown";
        settle(ok ? "removed" : "failed", { pid: identity.pid, exit: code });
        if (!ok) throw Error("desk_unknown");
        tab.proc = undefined;
      });
      void proc.ending.catch(() => {
        proc.ending = undefined;
        row.state = "unknown";
      });
    });
    try {
      settle("created", identity);
    } catch {
      void this.halt(tab).catch(() => {});
      throw Error("desk_unknown");
    }
    return id;
  }
  private async halt(tab: Tab) {
    const p = tab.proc;
    if (!p) return;
    // A forced exit is not a clean stop, even if a later probe sees no PID.
    if (p.retain) throw Error("desk_unknown");
    if (p.ending) return p.ending;
    p.ending = (async () => {
      const { child, identity, settle } = p;
      if (windows && child.exitCode === null && child.signalCode === null) {
        const result = spawnSync(
          join(
            process.env.SystemRoot ?? "C:\\Windows",
            "System32",
            "taskkill.exe",
          ),
          ["/pid", String(identity.pid), "/t", "/f"],
          { windowsHide: true, timeout: 2500, stdio: "ignore" },
        );
        if (result.status !== 0) throw Error("desk_unknown");
      }
      const ok = await stopProcessTree(child, identity, captureGroup(identity));
      p.retain = !ok;
      tab.row.exit = child.exitCode;
      tab.row.state = ok ? "ended" : "unknown";
      settle(ok ? "removed" : "failed", {
        pid: identity.pid,
        exit: child.exitCode,
      });
      if (!ok) throw Error("desk_unknown");
      tab.proc = undefined;
    })().catch((error) => {
      p.ending = undefined;
      tab.row.state = "unknown";
      throw error;
    });
    return p.ending;
  }
  async change(id: string, action: "clear" | "close" | "stop") {
    const tab = this.tabs.get(id);
    if (!tab) throw Error("desk_conflict");
    if (action === "clear") {
      tab.row.output = "";
      tab.row.cut = false;
      return;
    }
    await this.halt(tab);
    if (action === "close") this.tabs.delete(id);
  }
  async stop() {
    this.closing = true;
    this.pending = undefined;
    const results = await Promise.allSettled(
      [...this.tabs.values()].map((t) => this.halt(t)),
    );
    if (results.some((x) => x.status === "rejected"))
      throw Error("desk_unknown");
    this.tabs.clear();
  }
}
export async function openExternal(
  root: string,
  assets: RunnerAssetRegistry | undefined,
  input: { path: string; line: number; editor: Editor } | { url: string },
) {
  const env = environment();
  let program = windows ? "explorer.exe" : "/usr/bin/open",
    args: string[];
  if ("url" in input) {
    const url = new URL(input.url);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      throw Error("desk_scope");
    args = [url.href];
  } else {
    const file = entry(root, input.path);
    if (!lstatSync(file).isFile()) throw Error("desk_scope");
    const { editor, line } = input;
    if (editor === "system") {
      if (windows)
        program = join(
          process.env.SystemRoot ?? "C:\\Windows",
          "System32",
          "notepad.exe",
        );
      args = windows ? [file] : ["-t", file];
    } else {
      program = editor;
      args = ["code", "cursor", "windsurf"].includes(editor)
        ? ["--goto", file + ":" + line]
        : editor === "zed"
          ? [file + ":" + line]
          : ["--line", String(line), file];
    }
  }
  if (!assets?.planTerminal) throw Error("desk_unavailable");
  const exe = resolveExecutable(program, env, root);
  const finish = assets.planTerminal(6, exe);
  if (windows) {
    // The spawned GUI belongs to the user. Only the handoff is managed; waiting
    // for process exit would block the runner and could kill an open document.
    const child = spawn(exe, args, {
      cwd: root,
      env,
      stdio: "ignore",
      detached: true,
      shell: false,
    });
    let handedOff = false;
    try {
      await new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("spawn", resolve);
      });
      handedOff = true;
      child.unref();
    } finally {
      finish("removed", {
        pid: child.pid ?? null,
        handoff: handedOff ? "external" : "failed",
      });
    }
    return;
  }
  const result = spawnSync(exe, args, {
    cwd: root,
    env,
    stdio: "ignore",
    timeout: 4500,
    windowsHide: true,
  });
  finish("removed", { pid: result.pid ?? null, exit: result.status });
  if (result.status !== 0) throw Error("desk_unavailable");
}
