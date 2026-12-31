import { randomUUID } from "node:crypto";
import {
  isSchedules,
  type Schedule,
  type TaskLog,
  type StudioRequest,
  type StudioResult,
} from "@corax/protocol";
import { makeWorkspaceId } from "../persistence/session-repository.js";
import type { DeskRecords } from "../persistence/desk-records.js";
import type { Repository } from "./repository.js";
export class Schedules {
  private clock?: ReturnType<typeof setInterval>;
  private owner: string;
  private stopped = false;
  constructor(
    root: string,
    private db: DeskRecords,
    private repo: Repository,
    private now = () => Date.now(),
  ) {
    this.owner = makeWorkspaceId(root);
    try {
      this.arm(this.load().items);
    } catch {
      // Reload on the next interval even if the initial read was unavailable.
      this.arm();
    }
  }
  private arm(items?: Schedule[]) {
    if (this.stopped) return;
    clearInterval(this.clock);
    if (!items || items.some((x) => !x.paused)) {
      this.clock = setInterval(() => {
        try {
          this.tick();
        } catch {
          // Keep the next tick armed after a transient read or write failure.
        }
      }, 15000);
      this.clock.unref();
    }
  }
  stop() {
    this.stopped = true;
    clearInterval(this.clock);
  }
  private load() {
    const { revision, items } = this.db.get(this.owner, "schedules-v1") ?? {
      revision: 0,
      items: [],
    };
    if (
      !isSchedules(items) ||
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision)
    )
      throw Error("desk_invalid");
    return { revision, items };
  }
  private save(items: Schedule[], revision: number) {
    if (!isSchedules(items)) throw Error("desk_limit");
    this.db.set(
      this.owner,
      "schedules-v1",
      { revision: revision + 1, items },
      revision,
    );
    this.arm(items);
  }
  private check(row: Schedule, at: number, shared?: TaskLog) {
    let log: TaskLog = { at, state: "waiting", detail: "" };
    if (shared) log = { ...shared };
    else if (row.task === "changes") {
      try {
        const set = this.repo.review();
        log = {
          at,
          state: "done",
          detail: `${set.head.slice(0, 10)} · ${set.files.length}${set.partial ? "+" : ""}`,
        };
      } catch {
        log = { at, state: "error", detail: "desk_unavailable" };
      }
    }
    row.history = [log, ...row.history].slice(0, 20);
    row.next = at + row.minutes * 60000;
  }
  tick() {
    if (this.stopped) return;
    const at = this.now(),
      { items, revision } = this.load();
    const due = items.filter((x) => !x.paused && x.next <= at);
    if (!due.length) {
      if (!items.some((x) => !x.paused)) this.arm(items);
      return;
    }
    const checks = new Map<Schedule["task"], TaskLog>();
    for (const row of due) {
      this.check(row, at, checks.get(row.task));
      checks.set(row.task, row.history[0]);
    }
    this.save(items, revision);
  }
  request(
    q: Extract<
      StudioRequest,
      { kind: "schedule" | "schedules" | "changeSchedule" }
    >,
  ): StudioResult {
    if (this.stopped) throw Error("desk_unavailable");
    const { items, revision } = this.load();
    if (q.kind === "schedules") return { kind: q.kind, items, revision };
    if (q.revision !== revision) throw Error("desk_conflict");
    const at = this.now(),
      id = q.kind === "schedule" ? randomUUID() : q.id;
    if (q.kind === "schedule")
      items.unshift({
        id,
        minutes: q.minutes,
        task: q.task,
        paused: false,
        next: at + q.minutes * 60000,
        history: [],
      });
    else {
      const row = items.find((r) => r.id === id);
      if (!row) throw Error("desk_scope");
      if (q.action === "remove") items.splice(items.indexOf(row), 1);
      else if (q.action === "check") this.check(row, at);
      else if (q.action === "ack") {
        if (row.history[0]?.state !== "waiting") throw Error("desk_conflict");
        row.history[0].state = "acknowledged";
      } else {
        row.paused = q.action === "pause";
        row.next = at + row.minutes * 60000;
      }
    }
    this.save(items, revision);
    return { kind: q.kind, id };
  }
}
