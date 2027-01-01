import {
  isDeskRequest,
  nextMarks,
  pinLimit,
  isMaterials,
  isDeskResult,
  type DeskRequest,
  type DeskResult,
} from "@corax/protocol";
import type {
  Session,
  SessionEventSink,
} from "../orchestration/session-port.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { CodexAppServerPort } from "../codex/app-server.js";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";
import { redactSensitiveText } from "../security/redaction.js";
import { readMarks } from "../persistence/session-marks.js";
import { resumeState } from "./resume-state.js";
import { browse, findFiles } from "./files.js";
import { manageBookmarks } from "./bookmarks.js";
import { forkAt } from "./fork.js";
import { products } from "./products.js";
import { Schedules } from "./schedules.js";
import { Terminals, openExternal } from "./terminal.js";
import { discover } from "./discovery.js";
import { makeWorkspaceId } from "../persistence/session-repository.js";
import { Repository } from "./repository.js";
export class Workbench {
  private terminal: Terminals;
  private tasks?: Schedules;
  private opening?: Promise<void>;
  readonly repository: Repository;
  constructor(
    private root: string,
    private store: PersistenceStore | undefined,
    private emit: SessionEventSink,
    private agent: CodexAppServerPort,
    private sessions: Map<string, Session>,
    private busy: (id: string) => boolean,
    private deciding: () => boolean,
    private assets?: RunnerAssetRegistry,
    private unassociated = false,
    private assist?: (
      input: import("../providers/managed.js").AssistRequest,
    ) => Promise<Extract<DeskResult, { kind: "assist" }>>,
  ) {
    this.repository = new Repository(root, store?.desk, assets);
    this.terminal = new Terminals(root, assets);
    if (!unassociated && store?.desk)
      this.tasks = new Schedules(root, store.desk, this.repository);
  }
  async stop() {
    this.tasks?.stop();
    await this.opening?.catch(() => {});
    await this.terminal.stop();
  }
  async execute(request: DeskRequest) {
    try {
      if (!isDeskRequest(request)) throw Error("desk_invalid");
      if (
        this.unassociated &&
        ![
          "bookmarks",
          "bookmark",
          "fork",
          "deliveries",
          "reading",
          "draft",
          "resumeState",
          "organize",
          "attachments",
          "load",
          "save",
          "counters",
        ].includes(request.kind)
      )
        throw Error("desk_scope");
      const desk = await this.run(request);
      if (!isDeskResult(desk)) throw Error("desk_invalid");
      return { ok: true, desk };
    } catch (cause) {
      const code =
        cause instanceof Error &&
        /^desk_(conflict|protected|unmerged|diverged|limit|scope|busy|invalid|unavailable|unknown)$/.test(
          cause.message,
        )
          ? cause.message
          : "desk_unavailable";
      return { ok: false, error: { code, message: code } };
    }
  }
  private pendingPlan(id: string) {
    const plan = this.store?.latestPlan?.(id);
    return (
      !!plan &&
      (!plan.review ||
        plan.review.decision === "revision_requested" ||
        (plan.review.decision === "approved" &&
          !this.store?.hasRun?.(id, plan.revision.revisionId)))
    );
  }
  private async run(req: DeskRequest): Promise<DeskResult> {
    const store = this.store;
    const db = store?.desk;
    if (!store || !db) throw Error("desk_unavailable");
    if (
      (req.kind === "prepareShell" || req.kind === "tab") &&
      req.generation &&
      !this.terminal
        .list(true)
        .some(
          (tab) =>
            tab.id === req.tab &&
            tab.generation === req.generation &&
            (req.kind !== "prepareShell" ||
              (req.command === tab.command && tab.state === "ended")),
        )
    )
      throw Error("desk_conflict");
    switch (req.kind) {
      case "findTools": {
        const needle = req.query.normalize("NFC").toLowerCase();
        const match = (s: string) =>
          s.normalize("NFC").toLowerCase().includes(needle);
        const data = products(store, this.root, { kind: "library" });
        if (data.kind !== "library") throw Error("desk_invalid");
        return {
          kind: req.kind,
          ...findFiles(this.root, match),
          products: data.items
            .filter((p) => match(p.title) || match(p.versions.at(-1)!.text))
            .map(({ id, title }) => ({ id, title })),
        };
      }
      case "library":
      case "createProduct":
      case "reviseProduct":
      case "removeProduct":
        return products(store, this.root, req);
      case "terminals":
        return { kind: req.kind, tabs: this.terminal.list(req.metadataOnly) };
      case "tab":
        await this.terminal.change(req.tab, req.action);
        return { kind: req.kind, id: req.tab };
      case "openLocal":
      case "browseLocal":
        if (this.opening) throw Error("desk_busy");
        this.opening = openExternal(this.root, this.assets, req);
        try {
          await this.opening;
        } finally {
          this.opening = undefined;
        }
        return { kind: req.kind };
      case "schedule":
      case "schedules":
      case "changeSchedule":
        if (!this.tasks) throw Error("desk_unavailable");
        return this.tasks.request(req);
      case "discover":
        return discover(undefined, req.types, this.root);
      case "assist":
        if (!this.assist) throw Error("desk_unavailable");
        return this.assist(req);
      case "counters":
        return db.counters(makeWorkspaceId(this.root), req.since);
    }
    if (req.kind === "read" || req.kind === "paths")
      return browse(
        this.root,
        req.kind === "read" ? req.path : req.dir,
        req.kind === "read",
      );
    if (req.kind === "trees") return this.repository.worktrees();
    if (req.kind === "compare") return this.repository.compare(req.base);
    if (req.kind === "review") {
      if (req.group && !store.findSession?.(this.root, req.group))
        throw Error("desk_scope");
      return {
        kind: "review",
        changes: req.layer
          ? this.repository.layer(req.layer)
          : this.repository.inspect(req.group, req.turn, req.original),
      };
    }
    if (
      req.kind === "propose" ||
      req.kind === "confirm" ||
      req.kind === "prepareShell" ||
      req.kind === "runShell"
    ) {
      if (req.kind === "propose") {
        const source = req.revision.source;
        if (!source && req.revision.action !== "worktree")
          throw Error("desk_scope");
        if (
          source &&
          store.findSession?.(this.root, source.group)?.threadId !==
            source.thread
        )
          throw Error("desk_scope");
      }
      if (
        [...this.sessions.values()].some(
          (s) =>
            this.busy(s.id) ||
            this.pendingPlan(s.id) ||
            s.activeTurnId ||
            [
              "running",
              "starting",
              "interrupt_requested",
              "start_unknown",
            ].includes(s.status),
        ) ||
        this.deciding()
      )
        throw Error("desk_busy");
      if (req.kind === "prepareShell")
        return this.terminal.prepare(req.tab, req.command);
      if (req.kind === "runShell")
        return { kind: req.kind, id: this.terminal.run(req.ticket, db) };
      return req.kind === "propose"
        ? this.repository.propose(req.revision)
        : this.repository.confirm(req.digest);
    }
    if (req.kind === "bookmarks" || req.kind === "bookmark")
      return manageBookmarks(store, this.root, req);
    if (req.kind === "fork") {
      if (
        this.sessions.get(req.anchor.group)?.activeTurnId ||
        this.busy(req.anchor.group)
      )
        throw Error("desk_busy");
      return forkAt(store, this.root, this.emit, req.anchor, req.mode);
    }
    const owner = store.findSession?.(this.root, req.group);
    if (!owner || owner.threadId !== req.thread) throw Error("desk_scope");
    if (req.kind === "deliveries")
      return {
        kind: "deliveries",
        items: db.deliveries(req.group, req.thread),
      };
    if (
      req.kind === "reading" ||
      req.kind === "draft" ||
      req.kind === "resumeState"
    )
      return resumeState(db, req);
    if (req.kind === "organize") {
      const active = this.sessions.get(req.group);
      if (active && active.threadId !== req.thread) throw Error("desk_scope");
      const current = readMarks(db.get(req.group, "organization"), req.thread);
      const marks = nextMarks(current, req.action);
      if (!marks || req.revision !== current.revision)
        throw Error("desk_conflict");
      if (
        req.action === "archive" &&
        (this.busy(req.group) ||
          this.pendingPlan(req.group) ||
          active?.activeTurnId ||
          [owner.status, active?.status].some(
            (s) =>
              s &&
              [
                "running",
                "starting",
                "interrupt_requested",
                "start_unknown",
              ].includes(s),
          ) ||
          db.load(req.group).items.length)
      )
        throw Error("desk_busy");
      if (
        req.action === "pin" &&
        store.listSessions(this.root, { limit: pinLimit }, "pinned").length >=
          pinLimit
      )
        throw Error("desk_limit");
      db.set(
        req.group,
        "organization",
        { thread: req.thread, marks },
        req.revision,
      );
      return { kind: "organize", group: req.group, thread: req.thread, marks };
    }
    if (req.kind === "attachments") {
      const items = db.get(req.group, "ref:" + req.message)?.items;
      if (!isMaterials(items)) throw Error("desk_unavailable");
      return { kind: "attachments", items };
    }
    if (req.kind === "load") return db.load(req.group);
    if (req.kind === "save")
      return {
        kind: "save",
        revision: db.save(req.group, req.revision, req.items),
      };
    const session = this.sessions.get(req.group);
    const key = "note:" + req.id;
    if (
      this.deciding() ||
      this.busy(req.group) ||
      !session?.ordinaryNativeTurn ||
      session.turnAgent?.main !== "codex" ||
      session.turnAgent.nativeMode ||
      session.status !== "running" ||
      session.historySource !== "corax" ||
      session.threadId !== req.thread ||
      session.activeTurnId !== req.turn ||
      session.providerInstance !== req.instance ||
      this.agent.providerInstanceId !== req.instance ||
      !session.nativeId ||
      session.localCarrier?.nativeId !== session.nativeId ||
      this.agent.identity?.version !== "0.177.4" ||
      !this.agent.steerMain ||
      redactSensitiveText(req.text) !== req.text
    )
      throw Error("desk_scope");
    const note = { turn: req.turn, text: req.text, status: "unknown" };
    db.set(req.group, key, note, 0);
    const status = await this.agent
      .steerMain(session.nativeId, req.turn, req.text)
      .catch(() => "unknown" as const);
    db.set(req.group, key, { ...note, status }, 1);
    return { kind: "steer", status };
  }
}
