import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { NativeHistory } from "../src/codex/native-history.js";
import { dataDomain } from "../src/codex/profile.js";
import { setup } from "./fixtures/continuity.js";

const cwd = realpathSync(process.cwd());
const row = {
  id: "external",
  cwd,
  source: "cli",
  threadSource: "product-area",
  parentThreadId: null,
  agentRole: null,
  agentNickname: null,
  status: { type: "notLoaded" },
  ephemeral: false,
  updatedAt: 1,
  turns: [{ id: "head", status: "completed", items: [] }],
};

test("only an absolute data directory can identify a provider, never the Runner's relative cwd or a file", () => {
  // Synthetic input to the resolver only. No changes to the process or child environment.
  const domain = (path: string) => dataDomain({ CODEX_HOME: path });
  assert.match(domain(cwd), /^codex:[a-f0-9]{32}$/);
  for (const path of [
    ".",
    "",
    join(cwd, "package.json"),
    join(cwd, "missing-domain"),
  ])
    assert.equal(domain(path), "codex:unknown");
});

for (const change of ["domain", "capability"]) {
  test(
    "a thread created during a change of " +
      change +
      " never gets a local binding",
    async (t) => {
      const f = setup();
      t.after(f.cleanup);
      const r = f.launch();
      t.after(() => r.close());
      const start = f.agent.startThread.bind(f.agent);
      f.agent.startThread = async () => {
        const thread = await start();
        if (change === "domain") f.agent.providerInstanceId = "codex:other";
        else Object.defineProperty(f.agent, "history", { value: undefined });
        return thread;
      };
      const result = await r.send({ type: "session.create" });
      assert.equal(result.error?.code, "session_create_uncertain");
      assert.deepEqual(r.store.listSessions(f.workspace), []);
      assert.equal(r.store.latestSequence(), 0);
      assert.equal(f.agent.threadStarts, 1);
      assert.equal(f.agent.turnStarts, 0);
    },
  );
}

test("relative paths, child identities and malformed origins never supply previews, imports or restored ownership", async () => {
  for (const fields of [
    { cwd: "." },
    { agentRole: "worker" },
    { agentNickname: "helper" },
    { source: { subAgent: "review" } },
    { threadSource: ["subagent"] },
    { threadSource: "subagent" },
    { parentThreadId: "other" },
    { source: "unknown" },
  ]) {
    const bad = { ...row, ...fields };
    let claimed = false;
    const api = new NativeHistory(
      cwd,
      async (method, params) => ({
        id: 1,
        result:
          method === "thread/list"
            ? { data: [params.includedThreadIds ? row : bad], nextCursor: null }
            : {
                cwd,
                thread: method === "thread/read" && allowRead ? row : bad,
                approvalPolicy: "on-request",
                sandbox: { type: "readOnly" },
              },
      }),
      () => {
        claimed = true;
      },
    );
    let allowRead = false;
    assert.deepEqual((await api.list()).items, []);
    await assert.rejects(api.read(row.id), /session_scope_mismatch/);
    await assert.rejects(api.resume(row.id, "head"), /session_scope_mismatch/);
    allowRead = true;
    await assert.rejects(api.resume(row.id, "head"), /session_scope_mismatch/);
    assert(!claimed);
  }
});

test("cold continuation queries one visible unarchived ID before reading; ambiguous results preserve the saved conversation", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({
    type: "history.import",
    nativeId: row.id,
  });
  assert(sessionId);
  const before = r.store.listEvents(sessionId, 0);
  const saved = { ...row, cwd: f.workspace };
  const results = [
    [{ data: [], nextCursor: null }, "native_unknown"],
    [{ data: [saved] }, "native_unknown"],
    [{ data: [saved, saved], nextCursor: null }, "native_unknown"],
    [{ data: [saved], nextCursor: "more" }, "native_unknown"],
    [
      { data: [{ ...saved, archived: true }], nextCursor: null },
      "session_scope_mismatch",
    ],
    [
      { data: [{ ...saved, id: "other" }], nextCursor: null },
      "session_scope_mismatch",
    ],
    [{ data: [{ ...saved, cwd }], nextCursor: null }, "session_scope_mismatch"],
    [
      { data: [{ ...saved, agentRole: "worker" }], nextCursor: null },
      "session_scope_mismatch",
    ],
    [
      { data: [{ ...saved, status: { type: "active" } }], nextCursor: null },
      "native_busy",
    ],
    [
      { data: [{ ...saved, status: null }], nextCursor: null },
      "native_unknown",
    ],
    [undefined, "native_unknown"],
  ] as const;
  for (const [result, code] of results) {
    const calls: unknown[] = [];
    f.agent.history = new NativeHistory(f.workspace, async (method, params) => {
      calls.push({ method, params });
      if (!result) throw new Error("fixture unavailable");
      return { id: 1, result };
    });
    const failed = await r.send({
      type: "turn.send",
      sessionId,
      text: "continue",
    });
    assert.equal(failed.error?.code, code);
    assert.equal(
      (await r.send({ type: "session.open", sessionId })).continuation,
      "resume",
    );
    assert.deepEqual(calls, [
      {
        method: "thread/list",
        params: {
          includedThreadIds: [row.id],
          sourceKinds: ["cli", "vscode", "appServer"],
          currentAccountOnly: true,
          cwd: f.workspace,
          archived: false,
          useStateDbOnly: true,
          limit: 1,
        },
      },
    ]);
    assert.equal(r.store.bindings.latest(sessionId)?.head, "external-turn");
    assert.deepEqual(r.store.listEvents(sessionId, 0), before);
    assert.equal(f.agent.threadStarts + f.agent.turnStarts, 0);
  }
});
