import { publicThrough } from "../workbench/fork.js";
import { isRunFact, type MemoryCommand } from "@corax/protocol";
import { MemoryStore, memoryPath, memoryOwners, type Origin } from "./store.js";
import type { PersistenceStore } from "../persistence/store-port.js";
export class Memories {
  private db?: MemoryStore;
  constructor(
    private readonly history: PersistenceStore | undefined,
    private readonly workspace: string,
    private readonly settingsHistoryPath?: string,
  ) {}
  close() {
    this.db?.close();
    this.db = undefined;
  }
  private open() {
    if (!this.history) throw new Error("memory_unavailable");
    return (this.db ??= new MemoryStore(
      memoryPath(this.settingsHistoryPath ?? this.history.path),
    ));
  }
  private latest(sessionId?: string) {
    if (!this.history || !sessionId) return;
    let proof: Origin | undefined;
    let completed = false;
    for (const e of this.history.recentRunEvents?.(sessionId) ?? []) {
      if (!isRunFact(e.payload)) throw new Error("invalid_evidence");
      const f = e.payload;
      if (f.state === "started") proof = undefined;
      if (
        f.state === "verified" &&
        f.harness === "checksum" &&
        f.stepId &&
        f.file &&
        f.sha256
      )
        proof = {
          runId: f.runId,
          stepId: f.stepId,
          eventId: e.eventId,
          file: f.file,
          sha256: f.sha256,
        };
      completed = f.state === "completed" && proof?.runId === f.runId;
    }
    return completed ? proof : undefined;
  }
  command(command: MemoryCommand, model: string, sessionId?: string) {
    try {
      if (command.type === "memory.propose" && command.anchor) {
        if (!this.history || command.anchor.group !== sessionId)
          throw Error("memory_refused");
        publicThrough(this.history, this.workspace, command.anchor, true);
      }
      const proof = this.latest(sessionId);
      const owners = memoryOwners(this.workspace, model, proof?.runId);
      return {
        ok: true,
        memories: this.open().command(command, owners, proof),
      };
    } catch {
      return {
        ok: false,
        error: {
          code: "memory_refused",
          message: "Memory unavailable or invalid",
        },
      };
    }
  }
  context(sessionId: string, model: string) {
    if (!this.history) return;
    try {
      const proof = this.latest(sessionId);
      const entries = this.open().context(
        memoryOwners(this.workspace, model, proof?.runId),
      );
      if (!entries.length) return;
      return { records: entries };
    } catch {
      return { text: "", state: "unavailable" } as const;
    }
  }
}
