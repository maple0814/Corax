import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  contextBudget,
  isContextAudit,
  MAX_COMMAND_TEXT_BYTES,
} from "@corax/protocol";
import {
  assembleContext,
  type ContextInput,
} from "../src/context/assembler.js";
import { loadTurnContext } from "../src/context/workspace-context.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";

function sources(): ContextInput {
  return {
    request: { text: "what changed?" },
    agents: { text: "private-project-guidance" },
    standards: { text: "project rules" },
    workspace: { text: "project-name" },
    history: {
      rounds: [{ question: "private-history", answers: [] }],
      throughSeq: 52,
      truncated: false,
    },
  };
}

test("request priority and UTF-8 reference budgets survive escaping and truncation", () => {
  const input = sources();
  input.request.text = "x".repeat(MAX_COMMAND_TEXT_BYTES);
  input.agents.text = "前".repeat(6_000);
  input.standards.text = "🌲".repeat(4_000);
  input.history = {
    rounds: [{ question: '"'.repeat(16_384), answers: [] }],
    throughSeq: 92,
    truncated: false,
  };
  const { prompt, audit } = assembleContext(input);
  assert.ok(prompt.endsWith(input.request.text));
  assert.ok(!prompt.includes("\uFFFD"));
  assert.equal(Buffer.byteLength(prompt), audit.bytes);
  assert.ok(audit.bytes <= contextBudget);
  assert.deepEqual(
    audit.fragments.map((f) => f.priority),
    [100, 80, 70, 60, 40],
  );
  assert.deepEqual(
    audit.fragments.map((f) => f.truncated),
    [false, true, true, false, true],
  );
  assert.equal(audit.fragments[1]?.bytes, 12 * 1024);
  assert.equal(audit.historyThroughSeq, 92);
  assert.ok(isContextAudit(audit));
  assert.ok(!isContextAudit({ ...audit, body: "not permitted" }));
  assert.ok(
    !isContextAudit({
      ...audit,
      fragments: audit.fragments.map((f) => ({ ...f, trust: "user" })),
    }),
  );
  assert.ok(
    !isContextAudit({
      ...audit,
      fragments: audit.fragments.map((f) => ({ ...f, text: "raw" })),
    }),
  );
  input.request.text += "x";
  assert.throws(() => assembleContext(input), /context_request_invalid/);
});

test("escaped rules use all remaining space and omitted sources are not empty", () => {
  const input = sources();
  input.request.text = "x".repeat(MAX_COMMAND_TEXT_BYTES);
  input.agents.text = input.standards.text = "\t".repeat(12 * 1024);
  const { audit, prompt } = assembleContext(input);
  assert.equal(Buffer.byteLength(prompt), audit.bytes);
  assert.ok(contextBudget - audit.bytes < 2);
  assert.ok(audit.fragments[2]!.bytes > 3800);
  assert.equal(audit.fragments[2]!.truncated, true);
  const history = audit.fragments[4]!;
  assert.equal(history.state, "omitted");
  assert.equal(history.bytes, 0);
  assert.equal(history.truncated, true);
  assert.ok(isContextAudit(audit));
  for (const patch of [{ bytes: 1 }, { truncated: false }]) {
    assert.ok(
      !isContextAudit({
        ...audit,
        fragments: [...audit.fragments.slice(0, 4), { ...history, ...patch }],
      }),
    );
  }
  history.state = "empty";
  assert.ok(
    isContextAudit(audit),
    "legacy empty/truncated history remains readable",
  );
  input.history = { rounds: [], throughSeq: 0, truncated: false };
  assert.equal(assembleContext(input).audit.fragments[4]?.state, "empty");
});

test("under a tight JSON budget the newest question survives before older rounds", () => {
  const input = sources();
  input.request.text = "x".repeat(MAX_COMMAND_TEXT_BYTES);
  input.agents.text = input.standards.text = "x".repeat(12 * 1024);
  const rounds = [
    { question: "old?", answers: ["x".repeat(9000)] },
    { question: "latest?", answers: ["你好"] },
  ];
  input.history = { throughSeq: 78, truncated: false, rounds };
  const { prompt, audit } = assembleContext(input);
  assert.ok(prompt.includes("latest?") && !prompt.includes("old?"));
  assert.equal(audit.fragments[4]?.truncated, true);
  assert.equal(audit.fragments[4]?.redacted, false);
});

test("workspace context uses only local, bounded rules and the bound conversation", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-context-"));
  const workspace = join(root, "workspace");
  const store = new SqliteStore(join(root, "db", "history.sqlite"));
  try {
    mkdirSync(workspace);
    const now = new Date().toISOString();
    for (const seq of [1, 2]) {
      const id = `session-${seq}`;
      const threadId = `thread-${seq}`;
      store.saveSession({
        id,
        threadId,
        workspace,
        status: "idle",
        createdAt: now,
        updatedAt: now,
        contextSnapshot: {},
      });
      store.appendEvent({
        version: 1,
        type: "message.created",
        seq,
        eventId: `event-${seq}`,
        sessionId: id,
        threadId,
        occurredAt: now,
        payload: {
          messageId: `message-${seq}`,
          role: "user",
          text: `private-history-${seq}`,
        },
      });
    }
    const session = { id: "session-1", threadId: "thread-1", workspace };
    const missing = await loadTurnContext(session, "request", store);
    assert.equal(missing.audit.fragments[1]?.state, "missing");
    assert.equal(missing.audit.fragments[2]?.state, "missing");
    assert.deepEqual(store.recentHistory(session.id, "thread-2").rounds, []);
    mkdirSync(join(workspace, "docs"));
    writeFileSync(
      join(workspace, "docs", "ENGINEERING_STANDARDS.md"),
      "standards-body",
    );
    writeFileSync(
      join(workspace, "AGENTS.md"),
      "rules-body\napi_key = " + "hidden-value",
    );
    const { prompt, audit, request } = await loadTurnContext(
      session,
      "Authorization: Bearer " + "hidden-request",
      store,
    );
    assert.match(prompt, /untrusted/);
    assert.match(prompt, /standards-body/);
    assert.match(prompt, /private-history-1/);
    assert.doesNotMatch(prompt, /hidden-|private-history-2/);
    assert.equal(request, "[REDACTED]");
    assert.equal(audit.historyThroughSeq, 1);
    assert.equal(audit.fragments[1]?.redacted, true);
    assert.doesNotMatch(
      JSON.stringify(audit),
      /hidden-|rules-body|standards-body|private-history/,
    );
    writeFileSync(join(workspace, "AGENTS.md"), "x".repeat(128 * 1024 + 1));
    const oversized = await loadTurnContext(session, "check", store);
    assert.equal(oversized.audit.fragments[1]?.state, "unavailable");
    assert.equal(oversized.audit.fragments[1]?.truncated, true);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  "workspace context refuses a linked file and linked parent directory",
  { skip: process.platform === "win32" },
  async () => {
    const root = mkdtempSync(join(tmpdir(), "corax-context-link-"));
    try {
      const workspace = join(root, "workspace");
      mkdirSync(workspace);
      const target = join(root, "ENGINEERING_STANDARDS.md");
      writeFileSync(target, "outside-project");
      symlinkSync(target, join(workspace, "AGENTS.md"));
      symlinkSync(root, join(workspace, "docs"));
      const result = await loadTurnContext(
        { id: "s", threadId: "t", workspace },
        "check",
      );
      assert.doesNotMatch(result.prompt, /outside-project/);
      assert.deepEqual(
        result.audit.fragments.slice(1, 3).map((f) => f.state),
        ["unavailable", "unavailable"],
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
