import assert from "node:assert/strict";
import test from "node:test";
import { NativeHistory } from "../src/codex/native-history.js";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = realpathSync(process.cwd());
const turn = {
  id: "t",
  status: "completed",
  items: [
    { type: "userMessage", content: [{ type: "text", text: "hello" }] },
    { type: "reasoning", text: "hidden" },
    { type: "agentMessage", text: "world" },
  ],
};
const row = {
  id: "a",
  source: "cli",
  ephemeral: false,
  cwd,
  updatedAt: 2,
  status: { type: "notLoaded" },
  turns: [turn],
  preview: "hello",
};
test("preview is project scoped and deduplicated; import exposes only public messages and requires an unbroken head", async () => {
  const api = new NativeHistory(cwd, async (method, params) => {
    if (method === "thread/list") {
      assert.equal(params.cwd, cwd);
      assert.equal(params.archived, false);
      assert.equal(params.currentAccountOnly, true);
      assert.equal(params.modelProviders, undefined);
      return {
        id: 1,
        result: {
          data: [
            row,
            row,
            null,
            { ...row, id: "child", parentThreadId: "a" },
            { ...row, id: "wrong", cwd: tmpdir() },
            { ...row, id: "temporary", ephemeral: true },
            { ...row, id: "archived", archived: true },
          ],
        },
      };
    }
    assert.equal(method, "thread/read");
    assert.equal(params.includeTurns, true);
    return { id: 2, result: { thread: row } };
  });
  assert.deepEqual(
    (await api.list()).items.map((t) => t.nativeId),
    ["a"],
  );
  assert.deepEqual(
    (await api.read("a")).messages.map((t) => t.text),
    ["hello", "world"],
  );
  assert.deepEqual((await api.read("a", "t")).messages, []);
  await assert.rejects(api.read("a", "removed"), /native_diverged/);
  await assert.rejects(api.read("wrong"), /session_scope_mismatch/);
});
test("resume checks both responses and refuses busy, new head, wrong directory, policy mismatch and response loss", async () => {
  for (const issue of ["busy", "head", "cwd", "permission", "lost", "ok"]) {
    const calls: string[] = [];
    const api = new NativeHistory(cwd, async (method, params) => {
      calls.push(method);
      if (method === "thread/list")
        return { id: 0, result: { data: [row], nextCursor: null } };
      assert.equal(params.threadId, "a");
      if (method === "thread/read")
        return {
          id: 1,
          result: {
            thread:
              issue === "busy" ? { ...row, status: { type: "active" } } : row,
          },
        };
      assert.equal(params.sandbox, "read-only");
      assert.equal(params.approvalPolicy, "on-request");
      if (issue === "lost") throw new Error("timeout");
      return {
        id: 2,
        result: {
          cwd,
          thread: issue === "cwd" ? { ...row, cwd: tmpdir() } : row,
          sandbox: {
            type: issue === "permission" ? "workspaceWrite" : "readOnly",
          },
          approvalPolicy: "on-request",
        },
      };
    });
    const operation = api.resume("a", issue === "head" ? "stale" : "t");
    if (issue === "ok") await operation;
    else await assert.rejects(operation);
    assert.deepEqual(
      calls,
      issue === "busy" || issue === "head"
        ? ["thread/list", "thread/read"]
        : ["thread/list", "thread/read", "thread/resume"],
    );
  }
});

test("native import preserves the real head while excluding failed and interrupted responses", async () => {
  const api = new NativeHistory(cwd, async () => ({
    id: 1,
    result: {
      thread: {
        ...row,
        turns: [
          turn,
          ...["failed", "interrupted"].map((status) => ({
            ...turn,
            id: status,
            status,
          })),
        ],
      },
    },
  }));
  const imported = await api.read("a");
  assert.equal(imported.head, "interrupted");
  assert(imported.truncated);
  assert.deepEqual(
    imported.messages.map((m) => m.text),
    ["hello", "world"],
  );
});

test("native listing distinguishes an exact limit, eligible overflow, duplicates and unread pages", async () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({
    ...row,
    id: String(i),
  }));
  for (const scenario of [
    "exact",
    "other",
    "duplicate",
    "overflow",
    "next",
    "filtered",
  ]) {
    let calls = 0;
    const api = new NativeHistory(cwd, async (_, params) => {
      assert.equal(params.cursor, calls ? String(calls) : undefined);
      calls++;
      if (scenario === "filtered")
        return {
          id: calls,
          result: {
            data: [{ ...row, cwd: tmpdir() }],
            nextCursor: String(calls),
          },
        };
      if (scenario === "next")
        return { id: calls, result: { data: rows, nextCursor: String(calls) } };
      if (calls === 1)
        return {
          id: calls,
          result: { data: rows.slice(0, 99), nextCursor: "1" },
        };
      const tail =
        scenario === "exact"
          ? []
          : scenario === "other"
            ? [{ ...row, cwd: tmpdir() }]
            : scenario === "duplicate"
              ? [rows[0]]
              : [row];
      return {
        id: calls,
        result: { data: [rows[99], ...tail], nextCursor: null },
      };
    });
    const result = await api.list();
    assert.equal(
      result.truncated,
      ["overflow", "next", "filtered"].includes(scenario),
      scenario,
    );
    assert.equal(result.items.length, scenario === "filtered" ? 0 : 100);
    assert.equal(calls, scenario === "filtered" || scenario === "next" ? 5 : 2);
  }
});

test("invalid cursor cycles and malformed pages fail; malformed records never supply a title", async () => {
  for (const next of ["a", 42, {}, "", "x".repeat(4097)]) {
    let calls = 0;
    const api = new NativeHistory(cwd, async () => ({
      id: 1,
      result: { data: [row], nextCursor: ["a", "b", next][calls++] },
    }));
    await assert.rejects(api.list(), /native_unknown/);
    assert.equal(calls, 3);
  }
  for (const data of [Array(101).fill(row), {}, null])
    await assert.rejects(
      new NativeHistory(cwd, async () => ({ id: 1, result: { data } })).list(),
      /native_unknown/,
    );
  const bad = [
    { archived: "false" },
    { status: { type: ["idle"] } },
    { updatedAt: Number.MAX_SAFE_INTEGER },
    { source: ["cli"] },
    { ephemeral: 0 },
  ];
  const api = new NativeHistory(cwd, async () => ({
    id: 1,
    result: {
      data: [
        ...bad.map((fields, i) => ({
          ...row,
          id: String(i),
          name: "hidden",
          ...fields,
        })),
        row,
      ],
    },
  }));
  assert.deepEqual(await api.list(), {
    items: [{ nativeId: "a", title: "hello", updatedAt: 2 }],
    truncated: false,
  });
});

for (const mode of ["trimmed", "replaced", "reordered", "status", "same"])
  test(
    "resume verifies the entire sequence before claiming historical turns: " +
      mode,
    async () => {
      const before = [
        { ...turn, id: "first" },
        { ...turn, id: "second" },
        turn,
      ];
      const after = structuredClone(before);
      if (mode === "trimmed") after.shift();
      if (mode === "replaced") after[0].id = "other";
      if (mode === "reordered") after.reverse().push(after.shift()!);
      if (mode === "status") after[0].status = "failed";
      let claimed: readonly string[] = [];
      const api = new NativeHistory(
        cwd,
        async (method) => ({
          id: 1,
          result: {
            ...(method === "thread/list"
              ? { data: [row], nextCursor: null }
              : {}),
            thread: {
              ...row,
              turns: method === "thread/read" ? before : after,
            },
            cwd,
            sandbox: { type: "readOnly" },
            approvalPolicy: "on-request",
          },
        }),
        (_thread, ids) => {
          claimed = ids;
        },
      );
      if (mode === "same") {
        await api.resume("a", "t");
        assert.deepEqual(claimed, ["first", "second", "t"]);
      } else {
        await assert.rejects(api.resume("a", "t"), /native_diverged/);
        assert.deepEqual(claimed, []);
      }
    },
  );
