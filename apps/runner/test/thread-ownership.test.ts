import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { CodexAppServer } from "../src/codex/app-server.js";
import { ThreadOwnership } from "../src/codex/thread-ownership.js";
import { candidate } from "../src/codex/candidate.js";
async function fixture(t: TestContext, mode: string) {
  const root = mkdtempSync(join(tmpdir(), "corax-thread-test-"));
  const log = join(root, "requests");
  const server = new CodexAppServer({
    cwd: root,
    executable: process.execPath,
    env: {
      PATH: process.env.PATH,
      CORAX_APP_SERVER_TEST_MODE: mode,
      CORAX_CAPTURE_PATH: log,
    },
  });
  t.after(async () => {
    assert(await server.stop());
    rmSync(root, { recursive: true, force: true });
  });
  copyFileSync(
    new URL("./fixtures/codex-stdio.mjs", import.meta.url),
    join(root, "app-server"),
  );
  writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module" }));
  await server.start();
  const calls = () =>
    readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as { method: string; params: { threadId: string } },
      )
      .filter((r) => ["turn/start", "thread/unsubscribe"].includes(r.method))
      .map((r) => [r.method, r.params.threadId]);
  const worker = () =>
    server.generateCandidate("candidate", "fixture", AbortSignal.timeout(2500));
  const main = () => server.startThread(root);
  return { server, main, worker, calls, log };
}
for (const mode of [
  "carrier_conflict",
  "wrong_root",
  "persistent",
  "child",
  "nested_source",
  "missing_source",
  "agent_role",
  "agent_nickname",
  "malformed_origin",
  "nonempty",
  "wrong_approval",
  "writable",
  "other_model",
])
  test(
    mode + ": reject unverified ownership before sending, binding or detaching",
    async (t) => {
      const { main, worker, calls, server } = await fixture(t, mode);
      if (mode !== "other_model")
        await assert.rejects(
          main(),
          /codex_protocol_error|capability_unavailable/,
        );
      await assert.rejects(worker(), /executor_thread|executor_policy/);
      await assert.rejects(
        server.generateInThread(
          "worker",
          "task",
          "fixture",
          AbortSignal.timeout(1000),
        ),
        /executor_thread/,
      );
      assert.deepEqual(calls(), []);
    },
  );
test("a worker response reusing a live main ID cannot send or unsubscribe the user", async (t) => {
  const { main, worker, calls, server } = await fixture(t, "collision_worker");
  const thread = await main();
  await assert.rejects(worker(), /executor_thread/);
  await assert.rejects(main(), /codex_protocol_error/);
  assert.deepEqual(calls(), []);
  assert.equal(
    await server.generateInThread(
      thread.id,
      "main",
      "fixture",
      AbortSignal.timeout(2000),
    ),
    "OK",
  );
  assert.deepEqual(calls(), [["turn/start", thread.id]]);
});
test("a retired candidate cannot become a main thread or be reused for another step", async (t) => {
  const { main, worker, calls } = await fixture(t, "collision_main");
  assert.equal(await worker(), "OK");
  await assert.rejects(main(), /codex_protocol_error/);
  await assert.rejects(worker(), /executor_thread/);
  assert.deepEqual(calls(), [
    ["turn/start", "fake-thread"],
    ["thread/unsubscribe", "fake-thread"],
  ]);
});
test("two concurrent thread/start replies sharing an ID yield one send and one unsubscribe", async (t) => {
  const { worker, calls } = await fixture(t, "concurrent");
  const results = await Promise.allSettled([worker(), worker()]);
  assert.equal(
    results.filter((r) => r.status === "fulfilled" && r.value === "OK").length,
    1,
  );
  assert.equal(
    results.filter(
      (r) =>
        r.status === "rejected" &&
        r.reason instanceof Error &&
        r.reason.message === "executor_thread",
    ).length,
    1,
  );
  assert.deepEqual(calls(), [
    ["turn/start", "worker"],
    ["thread/unsubscribe", "worker"],
  ]);
});
test("an already resumed main is protected even when a worker reply looks freshly created", async (t) => {
  const { server } = await fixture(t, "success");
  const ownership = new ThreadOwnership();
  ownership.resume("resumed");
  const methods: string[] = [];
  await assert.rejects(
    ownership.generate(
      server,
      async (method, p) => {
        methods.push(method);
        return {
          id: 1,
          result: {
            cwd: p.cwd,
            model: "fixture",
            approvalPolicy: "never",
            sandbox: { type: "readOnly" },
            thread: {
              id: "resumed",
              cwd: p.cwd,
              source: "vscode",
              ephemeral: true,
              turns: [],
            },
          },
        };
      },
      server.identity!.cwd,
      "task",
      "fixture",
      AbortSignal.timeout(2000),
    ),
    /executor_thread/,
  );
  assert.deepEqual(methods, ["thread/start"]);
});
test("an item completion alone can expose a forbidden tool, while conflicting event aliases cannot deliver an answer", async () => {
  const server = new CodexAppServer({ cwd: process.cwd(), env: {} });
  server.startTurn = async () => ({ id: "current", raw: {} });
  const emit = (method: string, params: Record<string, unknown>) =>
    server.emit("notification", {
      method,
      params: { threadId: "main", turnId: "current", ...params },
    });
  let stops = 0;
  server.interruptTurn = async () => {
    stops++;
    emit("turn/completed", { turn: { id: "current", status: "interrupted" } });
  };
  const result = candidate(
    server,
    "main",
    "fixture",
    "step",
    AbortSignal.timeout(1500),
  );
  emit("item/completed", {
    thread: { id: "other" },
    item: { type: "agentMessage", text: "stale" },
  });
  emit("item/completed", {
    itemId: "other",
    item: { id: "current", type: "agentMessage", text: "stale" },
  });
  emit("turn/completed", { turn: { id: "current", status: "completed" } });
  await assert.rejects(result, /executor_empty/);
  const tool = candidate(
    server,
    "main",
    "fixture",
    "step",
    AbortSignal.timeout(1500),
  );
  emit("item/completed", { item: { type: "commandExecution" } });
  await assert.rejects(tool, /executor_tool/);
  assert.equal(stops, 1);
});

test("repeated turn IDs on the main thread cannot bind a previous response to a new attempt", async (t) => {
  const { main, server } = await fixture(t, "reuse_turn");
  const thread = await main();
  const ids: string[] = [];
  const send = () =>
    server.generateInThread(
      thread.id,
      "task",
      "fixture",
      AbortSignal.timeout(2000),
      (id) => ids.push(id.nativeTurn),
    );
  assert.equal(await send(), "OK");
  await assert.rejects(send(), /executor_unknown/);
  assert.deepEqual(ids, ["prior"]);
});
test("a conflicting RPC root cannot overwrite the model or bind a candidate", async (t) => {
  const { main, server } = await fixture(t, "wrong_turn_root");
  const thread = await main();
  await assert.rejects(
    server.startTurn(thread.id, "hello", { id: "changed" }),
    /codex_protocol_error/,
  );
  assert.equal(server.threadModel(thread.id), "fixture");
  const bindings: string[] = [];
  await assert.rejects(
    server.generateCandidate(
      "answer",
      "fixture",
      AbortSignal.timeout(2500),
      (id) => bindings.push(id.nativeTurn),
    ),
    /executor_unknown/,
  );
  assert.deepEqual(bindings, []);
});
test("ordinary turn starts cannot use unregistered or spent worker threads", async (t) => {
  const { server, worker, calls } = await fixture(t, "success");
  await assert.rejects(
    server.startTurn("unknown", "message"),
    /codex_protocol_error/,
  );
  assert.equal(await worker(), "OK");
  await assert.rejects(
    server.startTurn("worker", "message"),
    /codex_protocol_error/,
  );
  assert.equal(calls().length, 2);
});
test("completed text followed by a terminal tool record is not a successful candidate", async (t) => {
  const { worker, calls } = await fixture(t, "terminal_tool");
  await assert.rejects(worker(), /executor_tool/);
  assert.deepEqual(calls(), [
    ["turn/start", "worker"],
    ["thread/unsubscribe", "worker"],
  ]);
});
test("resumed turn IDs remain reserved only in their own thread", () => {
  const roles = new ThreadOwnership();
  roles.resume("main", ["old", "head"]);
  roles.resume("main", ["old", "head"]);
  roles.resume("other");
  assert.throws(() => roles.acceptTurn("main", "old"), /codex_protocol_error/);
  roles.acceptTurn("other", "old");
});

test("thread models survive interleaved starts, workers and failed selections", async (t) => {
  const { server, main, worker } = await fixture(t, "models");
  const a = await main(),
    b = await main();
  assert.equal(server.threadModel(a.id), "first");
  assert.equal(server.threadModel(b.id), "second");
  assert.equal(server.threadModel((await main()).id), undefined);
  assert.equal(server.threadModel((await main()).id), undefined);
  await server.startTurn(a.id, "select", { id: "chosen" });
  await server.startTurn(a.id, "follow");
  await assert.rejects(server.startTurn(a.id, "reject", { id: "refused" }));
  assert.equal(await worker(), "OK");
  assert.equal(server.threadModel("worker"), undefined);
  assert.equal(server.threadModel(a.id), "chosen");
  assert.equal(server.threadModel(b.id), "second");
});

for (const mode of ["mode_error", "duplicate_mode"])
  test(
    mode +
      ": unavailable mode negotiation does not dispatch Plan or disable ordinary chat",
    async (t) => {
      const { server, main, calls } = await fixture(t, mode);
      const a = await main();
      assert.equal(server.nativePlan, false);
      await assert.rejects(
        server.startTurn(a.id, "plan", undefined, "plan"),
        /capability_unavailable/,
      );
      assert.deepEqual(calls(), []);
      await server.startTurn(a.id, "ordinary");
      assert.deepEqual(calls(), [["turn/start", a.id]]);
    },
  );

test("after a native Plan only that thread resets, and even a rejected reset cannot leave main execution in Plan", async (t) => {
  const { server, main, worker, log } = await fixture(t, "models");
  const a = await main(),
    b = await main();
  if (process.platform !== "darwin") {
    await assert.rejects(
      server.startTurn(a.id, "plan", undefined, "plan"),
      /capability_unavailable/,
    );
    return;
  }
  await server.startTurn(
    a.id,
    "plan",
    { id: "chosen", effort: "high" },
    "plan",
  );
  await server.startTurn(b.id, "plain");
  assert.equal(await worker(), "OK");
  await assert.rejects(
    server.startTurn(a.id, "refused", { id: "refused" }),
    /codex_rpc_rejected/,
  );
  assert.equal(
    await server.generateInThread(
      a.id,
      "main",
      "chosen",
      AbortSignal.timeout(2000),
    ),
    "OK",
  );
  await server.startTurn(a.id, "plain");
  const frames = readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map(
      (line) =>
        JSON.parse(line) as { method: string; params: Record<string, unknown> },
    );
  assert.deepEqual(frames[0].params.capabilities, { experimentalApi: true });
  const turns = frames
    .filter((r) => r.method === "turn/start")
    .map((r) => r.params);
  const settings = {
    model: "chosen",
    reasoning_effort: "high",
    developer_instructions: null,
  };
  assert.deepEqual(
    turns.map((r) => r.collaborationMode),
    [
      { mode: "plan", settings },
      undefined,
      undefined,
      {
        mode: "default",
        settings: { ...settings, model: "refused", reasoning_effort: null },
      },
      { mode: "default", settings },
      undefined,
    ],
  );
  assert(
    turns.every((r) => !("sandboxPolicy" in r) && !("approvalPolicy" in r)),
  );
  assert.deepEqual(
    turns.map((r) => r.threadId),
    [a.id, b.id, "worker", a.id, a.id, a.id],
  );
});

test(
  "explicit permission applies to a single Codex turn, never its next implicit candidate",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const { server, main, log } = await fixture(t, "models");
    const thread = await main();
    const send = (mode: import("@corax/protocol").TurnPermission) =>
      server.startTurn(
        thread.id,
        "hello",
        undefined,
        undefined,
        undefined,
        mode,
      );
    await send("read-only");
    await send("approval-required");
    await send("auto-accept-edits");
    await send("auto");
    await send("full-access");
    await assert.rejects(
      server.startCompact(thread.id),
      /capability_unavailable/,
    );
    await assert.rejects(
      server.startTurn(
        thread.id,
        "plan",
        undefined,
        "plan",
        undefined,
        "full-access",
      ),
      /capability_unavailable/,
    );
    await assert.rejects(
      server.startTurn(
        thread.id,
        "refused",
        { id: "refused" },
        undefined,
        undefined,
        "read-only",
      ),
      /codex_rpc_rejected/,
    );
    await server.generateInThread(
      thread.id,
      "main",
      "chosen",
      AbortSignal.timeout(2500),
    );
    const turns = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter((x) => x.method === "turn/start")
      .map((x) => x.params);
    assert.deepEqual(
      turns.map((x) => [
        x.approvalPolicy,
        x.sandboxPolicy?.type,
        x.approvalsReviewer,
      ]),
      [
        ["never", "readOnly", "user"],
        ["untrusted", "readOnly", "user"],
        ["on-request", "workspaceWrite", "user"],
        ["on-request", "workspaceWrite", "auto_review"],
        [
          {
            granular: {
              mcp_elicitations: true,
              request_permissions: false,
              rules: false,
              sandbox_approval: false,
              skill_approval: false,
            },
          },
          "dangerFullAccess",
          "user",
        ],
        ["never", "readOnly", "user"],
        ["never", "readOnly", "user"],
      ],
    );
    assert(
      turns
        .filter((x) => x.sandboxPolicy.type === "readOnly")
        .every((x) => x.sandboxPolicy.networkAccess === false),
    );
  },
);
