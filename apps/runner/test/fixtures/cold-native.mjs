// A deliberately separate store: the only way to recall a marker is to resume
// the thread that accepted it in a previous process. Never capture raw prompts.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";

const cwd = process.cwd();
const root = dirname(cwd);
const stage = process.env.CORAX_COLD_STAGE;
assert.equal(basename(cwd), "workspace");
assert.match(basename(root), /^dev-cold-[a-f0-9-]{36}$/);
assert(["seed", "foreign", "diverged", "resume", "reopen"].includes(stage));
const saved = join(root, "synthetic-thread.json");
const record = (method, threadId, turnId) =>
  appendFileSync(
    join(root, "calls.jsonl"),
    JSON.stringify({ stage, method, threadId, turnId }) + "\n",
    { mode: 0o600 },
  );
const send = (...frames) =>
  process.stdout.write(
    frames
      .map((body) => JSON.stringify({ jsonrpc: "2.0", ...body }) + "\n")
      .join(""),
  );
const messages = (state, index) => [
  {
    id: randomUUID(),
    type: "userMessage",
    content: [
      {
        type: "text",
        text: index ? "recall the sample" : `remember ${state.marker}`,
      },
    ],
  },
  {
    id: randomUUID(),
    type: "agentMessage",
    text: index ? state.marker : stage === "diverged" ? "changed" : "recorded",
  },
];
const thread = (state) => ({
  id: state.id,
  cwd,
  ephemeral: false,
  source: "appServer",
  status: { type: "idle" },
  turns: state.turns.map((id, index) => ({
    id,
    status: "completed",
    items: messages(state, index),
  })),
});
let state;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  const reply = (result) => send({ id, result });
  if (method === "initialize") reply({ userAgent: "codex/0.177.4" });
  else if (method === "initialized") continue;
  else if (method === "collaborationMode/list")
    reply({ data: [{ mode: "default" }, { mode: "plan" }] });
  else if (method === "thread/list") {
    assert(stage === "resume" || stage === "diverged");
    const snapshot = JSON.parse(readFileSync(saved, "utf8"));
    assert.deepEqual(params, {
      cwd,
      archived: false,
      currentAccountOnly: true,
      includedThreadIds: [snapshot.id],
      sourceKinds: ["cli", "vscode", "appServer"],
      useStateDbOnly: true,
      limit: 1,
    });
    record(method, snapshot.id);
    reply({ data: [{ ...thread(snapshot), turns: [] }], nextCursor: null });
  } else if (method === "thread/read") {
    assert(stage === "resume" || stage === "diverged");
    assert.equal(params.includeTurns, true);
    const snapshot = JSON.parse(readFileSync(saved, "utf8"));
    assert.equal(snapshot.id, params.threadId);
    record(method, snapshot.id, snapshot.turns.at(-1));
    reply({ thread: thread(snapshot) });
  } else if (method === "thread/start" || method === "thread/resume") {
    assert.equal(params.cwd, cwd);
    assert.equal(params.sandbox, "read-only");
    assert.equal(params.approvalPolicy, "on-request");
    assert(!state);
    if (method === "thread/start") {
      assert.equal(stage, "seed");
      assert.equal(params.ephemeral, false);
      state = { id: randomUUID(), turns: [] };
    } else {
      assert.equal(stage, "resume");
      assert.equal(params.excludeTurns, false);
      state = JSON.parse(readFileSync(saved, "utf8"));
      assert.equal(state.id, params.threadId);
      assert(!line.includes(state.marker));
    }
    record(method, state.id, state.turns.at(-1));
    reply({
      thread: thread(state),
      cwd,
      approvalPolicy: "on-request",
      sandbox: { type: "readOnly" },
      model: "cold-model",
      reasoningEffort: "medium",
    });
  } else if (method === "turn/start") {
    assert(state && params.threadId === state.id);
    assert.equal(params.input.length, 1);
    const text = params.input[0].text;
    if (stage === "seed") {
      assert.equal(state.turns.length, 0);
      const marker = text.match(/sample-[a-f0-9]{12}/)?.[0];
      assert(marker);
      state.marker = marker;
    } else {
      assert.equal(stage, "resume");
      assert.equal(state.turns.length, 1);
      assert(text.includes("recall the sample"));
      assert(!line.includes(state.marker));
    }
    const turnId = randomUUID();
    state.turns.push(turnId);
    writeFileSync(saved, JSON.stringify(state), {
      flag: stage === "seed" ? "wx" : "w",
      mode: 0o600,
    });
    record(method, state.id, turnId);
    const ids = { threadId: state.id, turnId };
    const [user, answer] = messages(state, state.turns.length - 1);
    // The adapter must work even when no separate turn/started arrives and
    // the kernel supplies all JSON lines in a single stdout read.
    send(
      { id, result: { turn: { id: turnId } } },
      { method: "item/completed", params: { ...ids, item: user } },
      {
        method: "item/agentMessage/delta",
        params: {
          ...ids,
          itemId: answer.id,
          delta: answer.text,
        },
      },
      { method: "item/completed", params: { ...ids, item: answer } },
      {
        method: "turn/completed",
        params: {
          threadId: state.id,
          turn: { id: turnId, status: "completed" },
        },
      },
    );
  } else {
    record("unexpected");
    throw new Error("unexpected_native_call");
  }
}
