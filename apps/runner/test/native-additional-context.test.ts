import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CodexAppServer } from "../src/codex/app-server.js";
import {
  additionalContext,
  supportsAdditionalContext,
} from "../src/codex/additional-context.js";
import { prefix, separator } from "../src/security/history-visibility.js";
import { setup } from "./fixtures/continuity.js";

test("reference entries retain all UTF-8 code points with stable source keys and untrusted classification", () => {
  const agents = "边界😀\n".repeat(1100);
  const history = "User: earlier request\nAssistant: earlier answer";
  const result = additionalContext({ agents, history });
  const chunks = Object.entries(result).filter(([key]) =>
    key.startsWith("corax.agents."),
  );
  assert(chunks.length > 2);
  assert.deepEqual(
    chunks.map(([key]) => key),
    [...chunks.map(([key]) => key)].sort(),
  );
  assert.equal(chunks.map(([, entry]) => entry.value).join(""), agents);
  for (const entry of Object.values(result)) {
    assert.equal(entry.kind, "untrusted");
    assert(Buffer.byteLength(entry.value) <= 4000);
    assert(!entry.value.includes("\uFFFD"));
  }
  assert.equal(result["corax.history.0000"].value, history);
  assert.deepEqual(additionalContext({}), {});
});

test("actual adapter sends input independently and replaces or clears references on every turn", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-context-wire-")));
  const capture = join(root, "requests.jsonl");
  copyFileSync(
    new URL("./fixtures/codex-stdio.mjs", import.meta.url),
    join(root, "app-server"),
  );
  writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module" }));
  const codex = new CodexAppServer({
    cwd: root,
    executable: process.execPath,
    env: { CORAX_CAPTURE_PATH: capture, CORAX_APP_SERVER_TEST_MODE: "success" },
  });
  // This valid-looking envelope is the user's literal current request.
  const request =
    prefix +
    JSON.stringify({ workspace: "literal" }) +
    separator +
    "do not strip this text";
  try {
    await codex.start();
    const thread = await codex.startThread(root, false, "user");
    await codex.startTurn(
      thread.id,
      request,
      { id: "fixture", effort: "medium" },
      undefined,
      { agents: "项目规则😀", history: "previous" },
    );
    await codex.startTurn(
      thread.id,
      "follow",
      { id: "fixture", effort: "medium" },
      process.platform === "darwin" ? "plan" : undefined,
      { workspace: "new" },
    );
    await codex.startTurn(thread.id, "without references");
    assert.equal(await codex.stop(), true);
    const wire = readFileSync(capture, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            method: string;
            params: Record<string, unknown>;
          },
      );
    const turns = wire
      .filter((r) => r.method === "turn/start")
      .map((r) => r.params);
    assert.equal(turns.length, 3);
    if (supportsAdditionalContext(codex.identity?.version ?? "0.177.4")) {
      assert.deepEqual(turns[0].input, [{ type: "text", text: request }]);
      assert.deepEqual(
        turns[0].additionalContext,
        additionalContext({ agents: "项目规则😀", history: "previous" }),
      );
      assert.equal(turns[0].model, "fixture");
      assert.equal(turns[0].effort, "medium");
      assert.deepEqual(
        turns[1].additionalContext,
        additionalContext({ workspace: "new" }),
      );
      assert.deepEqual(turns[2].additionalContext, {});
      assert.deepEqual(turns[1].collaborationMode, {
        mode: "plan",
        settings: {
          model: "fixture",
          reasoning_effort: "medium",
          developer_instructions: null,
        },
      });
      assert.equal(
        (
          wire.find((r) => r.method === "initialize")?.params.capabilities as {
            experimentalApi: boolean;
          }
        ).experimentalApi,
        true,
      );
    } else {
      assert.deepEqual(turns[0].input, [
        {
          type: "text",
          text:
            prefix +
            JSON.stringify({ agents: "项目规则😀", history: "previous" }) +
            separator +
            request,
        },
      ]);
      assert.equal(turns[0].additionalContext, undefined);
    }
    assert(
      !wire.some((r) =>
        ["thread/list", "thread/read", "thread/resume"].includes(r.method),
      ),
    );
  } finally {
    await codex.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test("Corax sends clean native input and keeps local history in the separate reference channel after restart", async () => {
  const f = setup();
  const inputs: { request: string | undefined; references: unknown }[] = [];
  const start = f.agent.startTurn.bind(f.agent);
  f.agent.startTurn = async (...args) => {
    inputs.push({ request: args[1], references: args[4] });
    return start(...args);
  };
  let runner = f.launch();
  try {
    const group = await runner.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(group.sessionId);
    const send = (text: string, messageId: string) =>
      runner.send({
        type: "turn.send",
        historySource: "corax",
        sessionId: group.sessionId!,
        messageId,
        text,
      });
    const first = await send("remember UNIQUE_CONTEXT_MARK", "first");
    assert(first.turnId);
    runner.finish(
      runner.store.bindings.latest(group.sessionId)!.nativeId,
      first.turnId,
    );
    runner.close();
    runner = f.launch();
    assert(
      (await runner.send({ type: "session.open", sessionId: group.sessionId }))
        .ok,
    );
    const second = await send("recall the previous constraint", "second");
    assert(second.ok);
    assert.equal(inputs[0].request, "remember UNIQUE_CONTEXT_MARK");
    assert.equal(inputs[1].request, "recall the previous constraint");
    assert(
      JSON.stringify(inputs[1].references).includes("UNIQUE_CONTEXT_MARK"),
    );
    assert(!inputs[1].request?.includes("UNIQUE_CONTEXT_MARK"));
    assert.equal(f.agent.resumes.length, 0);
  } finally {
    runner.close();
    f.cleanup();
  }
});
