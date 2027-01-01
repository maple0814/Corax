import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
import {
  CORAX_VERSION,
  CORAX_PROTOCOL_VERSION,
  defaultPolicy,
  isRunnerReady,
  isContextAudit,
  isContextMemoryScopes,
  isPlanView,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  type CoraxCommand,
} from "@corax/protocol";
import { safeEnvironment } from "../apps/runner/src/codex/environment.js";
import { DatabaseAssets } from "../apps/runner/src/persistence/database-assets.js";
import { validateMacosRuntimePackage } from "./runtime-package.js";
import {
  legacyWorkspaceDatabasePath,
  workspaceDatabasePath,
} from "../apps/runner/src/persistence/session-repository.js";

import { checkRuntimeTurn } from "./fixtures/runtime-turn.js";

const windows = process.platform === "win32";
const lifecycle = process.argv[2] === "--lifecycle";
const args = process.argv.slice(lifecycle ? 3 : 2);
assert(args.length <= 1 && !args[0]?.startsWith("-"), "invalid_runtime_args");
const source =
  args[0] ??
  "src-tauri/target/release/bundle/macos/Corax.app/Contents/Resources/runtime";
const origin = windows ? "http://tauri.localhost" : "tauri://localhost";
const base = realpathSync(mkdtempSync(join(tmpdir(), "Corax 桌面验证 ")));
const runtime = join(base, "runtime");
const projectRoot = join(base, "ai.corax.desktop");
const a = join(base, "甲 项目"),
  b = join(base, "乙 项目");
const instanceDir = (id: string) =>
  join(projectRoot, ".corax", "instances", id);
async function until<T>(read: () => T | undefined, ms = 15000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = read();
    if (value !== undefined) return value;
    await delay(40);
  }
  throw new Error("runtime_smoke_timeout");
}
function gone(pid: number) {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ESRCH") return true;
  }
  return undefined;
}
let cleanupSafe = true;
async function scenario(
  workspace: string,
  action: (
    command: (
      input: CoraxCommand,
    ) => Promise<import("@corax/protocol").CoraxCommandResultEnvelope>,
    events: import("@corax/protocol").CoraxEvent[],
    retained: number,
  ) => Promise<void>,
  crash = false,
) {
  const instanceId = `app-${randomBytes(16).toString("hex")}`;
  const token = randomBytes(24).toString("hex");
  const env = safeEnvironment();
  if (!windows) env.PATH = "/usr/bin:/bin";
  const child = spawn(
    join(runtime, windows ? "node.exe" : "node"),
    ["--disable-warning=ExperimentalWarning", join(runtime, "runner.mjs")],
    { cwd: projectRoot, env, stdio: "pipe" },
  );
  let out = "",
    code = "runtime_start_failed";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => {
    code = /runner error: ([a-z_]+)/.exec(String(d))?.[1] ?? code;
  });
  child.stdin.on("error", () => {});
  child.stdin.write(
    JSON.stringify({
      version: CORAX_VERSION,
      protocolVersion: CORAX_PROTOCOL_VERSION,
      instanceId,
      token,
      projectRoot,
      workspace,
    }) + "\n",
  );
  const failures: unknown[] = [];
  let socket: WebSocket | undefined, pid: number | undefined;
  const connect = (site: string, key: string) =>
    new WebSocket("ws://127.0.0.1:4310/ws", ["corax.v1", `corax.auth.${key}`], {
      origin: site,
      handshakeTimeout: 3000,
    });
  try {
    const ready = await until(() => {
      if (child.exitCode !== null) throw new Error(code);
      return out.includes("\n") ? JSON.parse(out) : undefined;
    }, 20000);
    assert.equal(ready.pid, child.pid);
    assert.equal(ready.instanceId, instanceId);
    assert.equal(ready.coraxVersion, CORAX_VERSION);
    assert.equal(ready.port, 4310);
    assert.equal(ready.status, "runner_ready");
    const raw = readFileSync(
      join(instanceDir(instanceId), "manifest.json"),
      "utf8",
    );
    assert(!raw.includes(token) && !out.includes(token));
    pid = JSON.parse(raw).assets[3].expectedIdentity.pid;
    const bootstrap = await fetch("http://127.0.0.1:4310/bootstrap", {
      headers: { origin },
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(bootstrap.status, 404);
    for (const ws of [
      connect("http://localhost:4173", token),
      connect(origin, randomBytes(24).toString("hex")),
    ]) {
      await new Promise<void>((resolve, reject) => {
        ws.on("error", () => resolve()).on("open", () => {
          ws.terminate();
          reject(new Error("invalid_connection_accepted"));
        });
      });
    }
    const ws = (socket = connect(origin, token));
    const events: import("@corax/protocol").CoraxEvent[] = [];
    const results = new Map<
      string,
      import("@corax/protocol").CoraxCommandResultEnvelope
    >();
    let verified = false;
    ws.on("message", (raw) => {
      const data: unknown = JSON.parse(raw.toString());
      if (isRunnerReady(data)) verified = true;
      else if (isCoraxCommandResultEnvelope(data))
        results.set(data.requestId, data);
      else if (
        data &&
        typeof data === "object" &&
        "event" in data &&
        isCoraxEvent(data.event)
      )
        events.push(data.event);
    });
    ws.on("error", () => {});
    await until(() => verified || undefined);
    await action(
      async (command) => {
        if (
          lifecycle &&
          !["policy.get", "policy.set", "session.list"].includes(command.type)
        )
          throw new Error("unexpected_lifecycle_command");
        const requestId = randomUUID();
        ws.send(
          JSON.stringify({
            version: CORAX_PROTOCOL_VERSION,
            requestId,
            command,
          }),
        );
        const result = await until(() => results.get(requestId), 30000);
        if (!result.ok) throw new Error(result.error?.code ?? "command_failed");
        return result;
      },
      events,
      ready.retained,
    );
  } catch (error) {
    failures.push(error);
  } finally {
    socket?.terminate();
    if (crash) child.kill("SIGKILL");
    else child.stdin.end();
    try {
      await until(() => child.exitCode ?? child.signalCode ?? undefined);
      if (pid) await until(() => gone(windows ? pid! : -pid!));
      if (crash && !windows) assert.equal(child.signalCode, "SIGKILL");
      if (!crash) {
        assert.equal(child.exitCode, 0);
        assert(!existsSync(instanceDir(instanceId)));
      }
    } catch (e) {
      cleanupSafe = false;
      if (child.exitCode === null && !child.signalCode) child.kill();
      failures.push(e);
    }
  }
  if (failures.length)
    throw new AggregateError(failures, "runtime_check_failed");
  return instanceId;
}
function unknownFixture() {
  const other = instanceDir("app-" + "0".repeat(32));
  mkdirSync(other);
  const sentinel = join(other, "unknown");
  writeFileSync(sentinel, "preserve", { flag: "wx" });
  return () => {
    assert.deepEqual(readdirSync(other), ["unknown"]);
    assert.equal(readFileSync(sentinel, "utf8"), "preserve");
  };
}

function externalUserDataFixture() {
  const root = join(base, "external-user-data");
  const database = join(root, "history.sqlite");
  const receipt = join(root, "asset-manifest.json");
  const wal = `${database}-wal`;
  const shm = `${database}-shm`;
  const sentinel = join(root, "user-data-sentinel");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const assets = new DatabaseAssets(database);
  assets.writeAssetReceipt("created");
  writeFileSync(wal, "external-wal", { flag: "wx", mode: 0o600 });
  writeFileSync(shm, "external-shm", { flag: "wx", mode: 0o600 });
  writeFileSync(sentinel, "preserve", { flag: "wx", mode: 0o600 });
  const files = [receipt, database, wal, shm, sentinel].map((path) => ({
    path,
    bytes: readFileSync(path),
  }));
  return () => {
    for (const file of files) {
      assert(existsSync(file.path));
      assert.deepEqual(readFileSync(file.path), file.bytes);
    }
  };
}

// Exercise the packaged startup and reconciliation paths without creating a
// thread. In particular, confirm that a crash preserves the application-wide policy (ADR 0138).
async function checkLifecycle() {
  const policies = [
    {
      ...defaultPolicy,
      mode: "manual",
      parallel: 1,
      threshold: 71,
      report: "manual",
    },
    {
      ...defaultPolicy,
      participation: "coordinate",
      parallel: 2,
      threshold: 92,
    },
  ] as const;
  let stale: string | undefined;
  let preserved: (() => void) | undefined;
  const externalUserData = externalUserDataFixture();
  for (const [index, workspace] of [a, b, a, b].entries()) {
    const first = index < 2;
    const policy = policies[index % 2];
    const id = await scenario(
      workspace,
      async (command, events, retained) => {
        assert.equal(retained, first ? 0 : 1);
        if (stale) assert(!existsSync(instanceDir(stale)));
        preserved?.();
        externalUserData();
        assert.deepEqual(
          (await command({ type: "session.list" })).sessions,
          [],
        );
        assert.deepEqual(
          (await command({ type: "policy.get" })).policy,
          index === 0 ? defaultPolicy : policies[Math.min(index - 1, 1)],
        );
        if (first) {
          assert.deepEqual(
            (await command({ type: "policy.set", policy })).policy,
            policy,
          );
          assert.deepEqual(
            (await command({ type: "policy.get" })).policy,
            policy,
          );
        }
        assert.equal(events.length, 0);
      },
      index === 1,
    );
    if (index === 1) {
      stale = id;
      assert(existsSync(join(instanceDir(stale), "manifest.json")));
      preserved = unknownFixture();
    }
    for (const project of [a, b])
      assert.deepEqual(
        readdirSync(project),
        existsSync(workspaceDatabasePath(projectRoot, project))
          ? [".corax"]
          : [],
      );
    preserved?.();
    externalUserData();
  }
  console.log(
    JSON.stringify({
      check: "packaged-lifecycle",
      version: CORAX_VERSION,
      launches: 4,
      projects: 2,
      policyRestored: true,
      policyScope: "corax",
      crashReclaimed: true,
      unknownRetained: 2,
      externalUserDataRetained: true,
      turns: 0,
      shutdown: true,
    }),
  );
}
async function check() {
  validateMacosRuntimePackage(source, {
    product: "Corax",
    identifier: "ai.corax.desktop",
    version: CORAX_VERSION,
    protocolVersion: CORAX_PROTOCOL_VERSION,
    platform: process.platform,
    arch: process.arch,
  });
  const originDir = realpathSync(source);
  if (windows) {
    // The portable runtime is flat. Node 24.10 can silently skip recursive
    // copies between Windows volumes, including the default temp directory.
    mkdirSync(runtime);
    for (const file of readdirSync(originDir, { withFileTypes: true })) {
      assert(file.isFile(), "invalid_runtime_entry");
      copyFileSync(join(originDir, file.name), join(runtime, file.name));
    }
  } else cpSync(originDir, runtime, { recursive: true });
  for (const dir of [a, b, projectRoot]) mkdirSync(dir);
  if (lifecycle) return checkLifecycle();
  let id = "";
  let snapshot = "";
  let assessmentSnapshot = "";
  await scenario(a, async (command, events, retained) => {
    assert.equal(retained, 0);
    id = (await command({ type: "session.create" })).sessionId!;
    assert(id);
    for (const [stage, marker] of [
      ["first", "CORAX_A"],
      ["second", "CORAX_B"],
    ] as const) {
      const turn = await checkRuntimeTurn(events, id, stage, () =>
        command({
          type: "turn.send",
          sessionId: id,
          messageId: randomUUID(),
          text: `Do not use tools. Reply exactly ${marker}`,
        }),
      );
      assert(turn.events.some((e) => e.type === "message.delta"));
    }
    const ext = async (
      action: import("@corax/protocol").ExtensionAction,
      ticket?: string,
    ) =>
      (
        await command({
          type: "extension.manage",
          action,
          ...(ticket ? { ticket } : {}),
        })
      ).extension!;
    assert.equal((await ext("enable")).state, "active");
    const review = await checkRuntimeTurn(events, id, "review", () =>
      command({
        type: "turn.send",
        sessionId: id,
        text: "/skill review Review only this sentence: hello. No tools.",
      }),
    );
    assert(
      events
        .slice(review.start, review.end)
        .some(
          (e) =>
            e.sessionId === id &&
            e.type === "turn.starting" &&
            JSON.stringify(e.payload).includes("review:resources/read"),
        ),
    );
    const plan = await ext("plan");
    assert.equal((await ext("uninstall", plan.ticket)).result, "removed");
    const audit = new DatabaseSync(
      join(
        dirname(legacyWorkspaceDatabasePath(projectRoot, a)),
        "extensions",
        "registry.sqlite",
      ),
      { readOnly: true },
    );
    try {
      const proc = audit
        .prepare(
          "SELECT pid FROM manifest WHERE kind='stdio' ORDER BY rowid DESC LIMIT 1",
        )
        .get();
      assert(
        proc && typeof proc.pid === "number" && proc.pid > 1 && gone(proc.pid),
      );
      assert(
        !audit.prepare("SELECT 1 FROM manifest WHERE phase!='removed'").get(),
      );
      assert(!audit.prepare("SELECT 1 FROM config WHERE name='review'").get());
    } finally {
      audit.close();
    }
    const requested = process.env.CORAX_TEST_EXECUTOR;
    if (requested)
      assert(
        (await command({ type: "models.list" })).models?.some(
          (x) => x.id === requested,
        ),
      );
    if (requested) {
      const roles = await command({
        type: "provider.manage",
        action: "roles",
        plan: "",
        exec: requested,
      });
      assert.equal(roles.providers?.exec, requested);
    }
    const planned = await checkRuntimeTurn(events, id, "planning", () =>
      command({
        type: "turn.send",
        sessionId: id,
        ...(requested ? { executor: requested } : {}),
        text: "/corax orchestrate Create one new greeting.txt containing HELLO. Use exactly one codex create step followed by one dependent checksum verification step reading greeting.txt. Use executorProfileId codex for the first step and checksum for the second. Both steps must have retryPolicy.maxRetries 0. No tools.",
      }),
    );
    const view = planned.events.find((e) => e.type === "plan.revised")?.payload;
    assert(isPlanView(view));
    assert.deepEqual(readdirSync(a), [".corax"]);
    const { draft, executors, author, workspace } = view.revision;
    assert(workspace === a && view.revision.sessionId === id && !view.review);
    const [create, verify] = draft.steps;
    assert(
      draft.steps.length === 2 &&
        create.executorProfileId === "codex" &&
        verify.executorProfileId === "checksum",
    );
    assert(
      executors?.length === 2 &&
        executors.some(
          (e) =>
            e.id === "codex" &&
            e.harness === "codex" &&
            e.model === (requested ?? author) &&
            e.version === "0.177.4" &&
            !e.ref,
        ) &&
        executors.some(
          (e) =>
            e.id === "checksum" &&
            e.harness === "checksum" &&
            e.model === "sha256",
        ),
    );
    assert.deepEqual(create.dependsOn, []);
    assert.deepEqual(verify.dependsOn, [create.stepId]);
    assert.deepEqual(create.expectedArtifacts, ["greeting.txt"]);
    assert.deepEqual(verify.expectedArtifacts, []);
    assert(create.allowedCapabilities.includes("create"));
    assert.deepEqual(verify.allowedCapabilities, ["read"]);
    for (const step of draft.steps) {
      assert.deepEqual(step.workspaceScope, ["greeting.txt"]);
      assert(step.retryPolicy.maxRetries === 0);
    }
    const { revisionId, hash } = view.revision;
    await command({
      type: "plan.review",
      sessionId: id,
      revisionId,
      hash,
      decision: "approved",
    });
    assert(
      events.some(
        (e) =>
          e.type === "plan.reviewed" &&
          isPlanView(e.payload) &&
          e.payload.review?.hash === hash,
      ),
    );
    assert.deepEqual(readdirSync(a), [".corax"]);
    const start = {
      type: "run.start",
      sessionId: id,
      revisionId,
      hash,
    } as const;
    await command(start);
    const final = await until(
      () =>
        events.find(
          (e) =>
            e.type === "run.fact" &&
            !e.payload.stepId &&
            e.payload.state !== "started",
        ),
      120000,
    );
    assert.equal(
      final.payload.state,
      "completed",
      JSON.stringify(
        events
          .filter((e) => e.type === "run.fact")
          .map((e) => [
            e.payload.state,
            e.payload.state === "failed" ? e.payload.detail : "",
          ]),
      ),
    );
    assert.equal(readFileSync(join(a, "greeting.txt"), "utf8").trim(), "HELLO");
    assert(
      events.some(
        (e) =>
          e.type === "run.fact" &&
          e.payload.harness === "checksum" &&
          e.payload.state === "verified" &&
          e.payload.sha256 ===
            createHash("sha256")
              .update(readFileSync(join(a, "greeting.txt")))
              .digest("hex"),
      ),
    );
    const graph = (
      await until(() =>
        events.find(
          (e) =>
            e.type === "workflow.graph" &&
            e.payload.runId === final.payload.runId,
        ),
      )
    ).payload;
    assert.equal(graph.status, "completed");
    snapshot = JSON.stringify(graph);
    const assessment = (
      await until(
        () =>
          events.find(
            (e) =>
              e.type === "workflow.assessed" && e.payload.runId === graph.runId,
          ),
        60000,
      )
    ).payload;
    assert.equal(assessment.model, view.revision.author);
    assert.equal(assessment.hash, hash);
    assert(assessment.summary && assessment.result !== "unavailable");
    assessmentSnapshot = JSON.stringify(assessment);
    if (requested) {
      assert(view.revision.executors?.some((x) => x.model === requested));
      assert.notEqual(view.revision.author, requested);
      assert(
        events.some(
          (e) =>
            e.type === "run.fact" &&
            e.payload.state === "created" &&
            e.payload.model === requested,
        ),
      );
    }
    const exported = await command({
      type: "report.export",
      sessionId: id,
      runId: String(graph.runId),
    });
    const report = readFileSync(
      join(
        dirname(workspaceDatabasePath(projectRoot, a)),
        exported.reportName!,
      ),
      "utf8",
    );
    assert.equal(JSON.parse(report).artifacts.length, 2);
    assert(!report.includes(String(assessment.summary)));
    assert(!report.includes("greeting.txt") && !report.includes(a));
    console.log(
      JSON.stringify({
        planner: view.revision.author,
        executor: view.revision.executors?.map((x) => x.model),
        report: true,
      }),
    );
    await assert.rejects(command(start), /run_refused/);
    const proof = (await command({ type: "memory.extract", sessionId: id }))
      .memories![0]!;
    assert.equal(proof.source, "verification");
    assert.equal(proof.state, "candidate");
    await command({ type: "memory.delete", sessionId: id, id: proof.id });
    const memory = (
      await command({
        type: "memory.propose",
        scope: "project",
        key: "greeting",
        value: "CORAX_MEMORY_OK",
        days: 1,
      })
    ).memories![0]!;
    assert.equal(memory.state, "candidate");
    const confirmed = await command({ type: "memory.confirm", id: memory.id });
    assert(
      confirmed.memories?.some(
        (x) =>
          x.id === memory.id &&
          x.state === "active" &&
          x.scope === "project" &&
          x.value === "CORAX_MEMORY_OK",
      ),
      "runtime_memory_not_active",
    );
    const next = (await command({ type: "session.create" })).sessionId!;
    assert(next && next !== id, "runtime_memory_session");
    const beforeMemory = events.length;
    const remembered = await checkRuntimeTurn(
      events,
      next,
      "memory",
      async () => {
        const reply = await command({
          type: "turn.send",
          sessionId: next,
          text: "Reply only with the value of the confirmed memory named greeting. No tools.",
        });
        const starts = events
          .slice(beforeMemory)
          .filter((e) => e.type === "turn.starting" && e.sessionId === next);
        const payload = starts[0]?.payload;
        assert(
          starts.length === 1 &&
            payload &&
            isContextAudit(payload.context) &&
            isContextMemoryScopes(payload.memoryScopes, payload.context) &&
            payload.memoryScopes.length === 1 &&
            payload.memoryScopes[0] === "project",
          "runtime_memory_audit_missing",
        );
        console.log(
          JSON.stringify({ check: "memory-assembly", projectSource: true }),
        );
        return reply;
      },
    );
    assert(
      remembered.events
        .filter((e) => e.type === "message.delta")
        .map((e) => e.payload.delta)
        .join("")
        .includes("CORAX_MEMORY_OK"),
      "runtime_memory_marker_mismatch",
    );
    const revoked = await command({ type: "memory.revoke", id: memory.id });
    assert(
      revoked.memories?.some(
        (x) => x.id === memory.id && x.state === "revoked",
      ),
      "runtime_memory_not_revoked",
    );
    const name = (await command({ type: "history.backup" })).backupName!;
    assert.match(name, /^backup-[a-f0-9-]+\.sqlite$/);
    const path = join(dirname(workspaceDatabasePath(projectRoot, a)), name);
    const restored = join(base, "restored.sqlite");
    cpSync(path, restored, { force: false, errorOnExist: true });
    const db = new DatabaseSync(restored, { readOnly: true });
    try {
      assert.equal(
        db.prepare("PRAGMA integrity_check").get()?.integrity_check,
        "ok",
      );
      assert.equal(
        db
          .prepare(
            "SELECT payload_json FROM event WHERE type='workflow.graph' AND session_id=?",
          )
          .get(id)?.payload_json,
        snapshot,
      );
      assert.equal(
        db
          .prepare(
            "SELECT COUNT(*) AS total FROM event WHERE type='workflow.graph'",
          )
          .get()?.total,
        1,
      );
      assert.equal(
        db
          .prepare(
            "SELECT conversation_id FROM conversation WHERE conversation_id=?",
          )
          .get(id)?.conversation_id,
        id,
      );
    } finally {
      db.close();
    }
    assert.equal(
      JSON.parse(readFileSync(path + ".json", "utf8")).sha256,
      createHash("sha256").update(readFileSync(path)).digest("hex"),
    );
  });
  const stale = await scenario(
    b,
    async (command) => {
      assert.deepEqual((await command({ type: "session.list" })).sessions, []);
      assert.equal(
        (await command({ type: "provider.manage", action: "list" })).providers
          ?.exec,
        "",
      );
    },
    true,
  );
  assert(existsSync(instanceDir(stale)));
  const preserved = unknownFixture();
  await scenario(a, async (command, _, retained) => {
    assert.equal(retained, 1);
    assert.equal(
      (await command({ type: "provider.manage", action: "list" })).providers
        ?.exec,
      process.env.CORAX_TEST_EXECUTOR || "",
    );
    assert(!existsSync(instanceDir(stale)));
    preserved();
    assert(
      (await command({ type: "session.list" })).sessions?.some(
        (x) => x.id === id,
      ),
    );
    let lastSeq = 0;
    const replayed: string[] = [];
    const assessments: string[] = [];
    for (;;) {
      const page = await command({
        type: "session.replay",
        sessionId: id,
        lastSeq,
      });
      assert(page.events);
      for (const e of page.events)
        if (e.type === "workflow.assessed")
          assessments.push(JSON.stringify(e.payload));
      for (const event of page.events)
        if (event.type === "workflow.graph")
          replayed.push(JSON.stringify(event.payload));
      if (page.replayComplete) break;
      assert(page.nextSeq && page.nextSeq > lastSeq);
      lastSeq = page.nextSeq;
    }
    assert.deepEqual(replayed, [snapshot]);
    assert.deepEqual(assessments, [assessmentSnapshot]);
  });
  assert.deepEqual(readdirSync(a).sort(), [".corax", "greeting.txt"]);
  assert.deepEqual(readdirSync(b), [".corax"]);
  console.log(
    JSON.stringify({
      check: "desktop-runtime",
      version: CORAX_VERSION,
      turns: 5,
      extensions: true,
      memoryReuse: true,
      planReview: true,
      execution: true,
      checksum: true,
      backup: true,
      isolatedRestore: true,
      replayMatchesSnapshot: true,
      plannerAssessment: true,
      workspaceIsolation: true,
      crashRecovery: true,
      unknownRetained: true,
      shutdown: true,
    }),
  );
}
try {
  await check();
} finally {
  if (cleanupSafe) rmSync(base, { recursive: true, force: true });
}
