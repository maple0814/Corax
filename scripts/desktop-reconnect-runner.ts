import { referencePrompt } from "../apps/runner/src/context/turn-input.js";
// Only used by the debug desktop-reconnect scenario. No real provider or user home.
import assert from "node:assert/strict";
import { basename, dirname, join } from "node:path";
import { realpathSync, readdirSync } from "node:fs";
import {
  CORAX_VERSION,
  parseRunnerConfig,
} from "../apps/runner/src/config/index.js";
import { createDevInstance } from "../apps/runner/src/isolation/manifest.js";
import {
  CodexAppServer,
  safeEnvironment,
  type CodexRequestMethod,
} from "../apps/runner/src/codex/app-server.js";
import { startRunnerServer } from "../apps/runner/src/server/index.js";
import { verifyProjectAsset } from "./fixtures/project-probe.js";
import { coldModels } from "./fixtures/local-cold-contract.js";
import {
  prefix,
  separator,
  standaloneRequest,
} from "../apps/runner/src/security/history-visibility.js";

async function main() {
  const { workspace, instanceId, projectRoot } = parseRunnerConfig();
  const leg = process.env.CORAX_RECONNECT_LEG;
  const real = process.env.CORAX_RECONNECT_MODE === "real";
  const seed = process.env.CORAX_RECONNECT_SEED;
  const toolReconnect =
    process.env.CORAX_SMOKE_CASE === "runner-tool-reconnect";
  assert(
    process.platform === "darwin" &&
      process.argv.includes("--supervised") &&
      process.env.CORAX_MODE === "dev-isolated" &&
      (process.env.CORAX_SMOKE_CASE === "runner-reconnect" || toolReconnect) &&
      process.env.VITE_CORAX_WINDOW_TEST === "1",
  );
  assert(
    leg === "seed" ||
      leg === "resume" ||
      leg === "reopen" ||
      (toolReconnect && leg === "tool"),
  );
  assert(!real || (seed && /^[a-f0-9]{64}$/.test(seed)));
  assert(
    instanceId &&
      /^dev-desktop-[a-f0-9-]{36}$/.test(instanceId) &&
      instanceId === process.env.CORAX_SMOKE_INSTANCE &&
      workspace === process.env.CORAX_WORKSPACE &&
      basename(workspace) === "workspace" &&
      /^dev-window-probe-[a-f0-9-]{36}$/.test(basename(dirname(workspace))) &&
      dirname(dirname(workspace)) ===
        realpathSync(join(projectRoot, ".corax/dev")),
  );
  verifyProjectAsset(workspace, leg !== "seed" && leg !== "tool");
  if (leg === "seed" || leg === "tool")
    assert.equal(readdirSync(workspace).length, 0);
  const expected = leg === "reopen" ? [] : ["thread/start", "turn/start"];
  let requests = 0;
  const marker = seed ? "F1_" + seed : "";
  const firstRequest = real
    ? "No tools, files or delegation. Remember this marker without repeating it. Output BLUE exactly 320 times separated only by single spaces. FIRST_MARK: " +
      marker
    : leg === "tool"
      ? "Start one synthetic read-only tool event, then reply DONE."
      : "Remember the amber constraint";
  const followRequest = real
    ? "No tools, files or delegation. From the Corax public history, reply only with the exact FIRST_MARK value. No punctuation or other text."
    : "Continue the unfinished answer";
  const expectedModel = coldModels[leg === "seed" || leg === "tool" ? 0 : 1];
  function historicalReference(text: string) {
    if (!real || leg !== "resume") return;
    assert(text.startsWith(prefix));
    const end = text.indexOf("\n", prefix.length);
    assert(end > prefix.length && text.startsWith(separator, end));
    const ref: unknown = JSON.parse(text.slice(prefix.length, end));
    assert(ref && typeof ref === "object" && !Array.isArray(ref));
    const history = (ref as { history?: unknown }).history;
    assert(typeof history === "string");
    assert(history.includes("FIRST_MARK: " + marker));
    assert(history.includes("Assistant: [unfinished response]\n"));
    const blue =
      history.match(/Assistant: \[unfinished response\]\n([A-Z ]+)/)?.[1] ?? "";
    assert(blue.length > 0 && /^(?:BLUE ?)+$/.test(blue));
  }
  class Controlled extends CodexAppServer {
    protected override resolveDomain() {
      return real ? super.resolveDomain() : "codex:" + "d1".repeat(16);
    }
    override async startThread(cwd: string, temporary?: boolean) {
      assert(temporary && cwd === workspace && !this.history);
      return super.startThread(cwd, temporary);
    }
    override async startTurn(...args: Parameters<CodexAppServer["startTurn"]>) {
      try {
        assert(leg !== "reopen" && !args[3] && args[2]?.id === expectedModel);
        assert.equal(
          standaloneRequest(referencePrompt(args[1], args[4] ?? {})),
          leg === "seed" || leg === "tool" ? firstRequest : followRequest,
        );
        assert(!args[1].includes("unsent-reconnect-draft"));
        historicalReference(referencePrompt(args[1], args[4] ?? {}));
        return await super.startTurn(...args);
      } catch (error) {
        if (toolReconnect) {
          const detail = error instanceof Error ? error.message : "unknown";
          console.log(
            "CORAX_RECONNECT_TOOL_FAILURE",
            detail,
            this.stderrText.slice(0, 300),
          );
        }
        throw error;
      }
    }
  }
  const codex = new Controlled({
    cwd: workspace,
    ...(real
      ? { env: safeEnvironment() }
      : {
          executable: join(
            projectRoot,
            "scripts/fixtures/local-cold-native.mjs",
          ),
          env: {
            PATH: dirname(process.execPath),
            CORAX_LOCAL_COLD_MODE: "synthetic",
            CORAX_LOCAL_COLD_SCENARIO:
              leg === "tool" ? "tool-reconnect" : "active",
            CORAX_LOCAL_COLD_STAGE: leg,
          },
        }),
    nativeHistory: false,
  });
  codex.on("requestMethod", ({ method }: CodexRequestMethod) => {
    if (["initialize", "collaborationMode/list", "model/list"].includes(method))
      return;
    if (method !== expected[requests++]) {
      console.log("CORAX_WINDOW failed");
      throw Error("unexpected_rpc");
    }
    if (method === "turn/start") console.log("CORAX_RECONNECT_RPC", leg);
  });
  let toolId: string | undefined;
  let toolStarts = 0;
  let toolCompletions = 0;
  codex.on("notification", ({ method, params }) => {
    if (!toolReconnect || !["item/started", "item/completed"].includes(method))
      return;
    const item = params.item;
    if (!item || typeof item !== "object" || item.type !== "commandExecution")
      return;
    assert.equal(
      item.command,
      "synthetic read-only tool event (no process started)",
    );
    assert(typeof item.id === "string" && item.id);
    if (method === "item/started") {
      assert.equal(item.status, "inProgress");
      assert.equal(toolStarts, 0);
      toolId = item.id;
      toolStarts++;
      console.log("CORAX_RECONNECT_RPC tool-start");
      return;
    }
    assert.equal(item.id, toolId);
    assert.equal(item.status, "completed");
    assert.equal(item.exitCode, 0);
    assert.equal(toolCompletions, 0);
    toolCompletions++;
    console.log("CORAX_RECONNECT_RPC tool-complete");
  });
  const instance = createDevInstance({
    projectRoot,
    workspace,
    instanceId,
    coraxVersion: CORAX_VERSION,
  });
  const parent = process.ppid;
  let stop!: () => void;
  const done = new Promise<void>((resolve) => {
    stop = resolve;
  });
  const owner = setInterval(() => {
    if (process.ppid !== parent) stop();
  }, 250);
  process.stdin.once("end", stop);
  process.stdin.resume();
  codex.once("exit", stop);
  try {
    const runner = await startRunnerServer({
      instance,
      workspace,
      codex,
      requestedPort: 4310,
    });
    await done;
    await runner.close();
    if (leg === "tool") {
      assert.equal(requests, 2);
      assert.equal(toolStarts, 1);
      assert.equal(toolCompletions, 1);
      assert(!codex.isRunning);
    } else {
      assert(leg === "reopen" && requests === 0 && !codex.isRunning);
    }
    console.log("CORAX_RECONNECT_RPC reopen");
  } finally {
    clearInterval(owner);
    process.stdin.off("end", stop);
    process.stdin.pause();
    codex.off("exit", stop);
    if (codex.isRunning) await codex.stop();
  }
}
main().catch(() => {
  console.log("CORAX_WINDOW failed");
  process.exitCode = 1;
});
