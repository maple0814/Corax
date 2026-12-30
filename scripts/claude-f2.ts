import { chatBridge } from "./fixtures/claude-f2-chat.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { join, dirname } from "node:path";
import { mkdirSync } from "node:fs";
import { type PlanStep } from "@corax/protocol";
import {
  admit,
  reviewPlan,
  revise,
  digest,
  type Scope,
} from "../apps/runner/src/domain/plan/admission.js";
import {
  captureGroup,
  resolveExecutable,
  stopProcessTree,
} from "../apps/runner/src/codex/process-tree.js";
import {
  ApprovedFiles,
  rootIdentity,
  checksum,
} from "../apps/runner/src/workspace/approved-files.js";
import {
  paymentFiles,
  service,
} from "../apps/runner/test/fixtures/payment-files.js";
import { testPayment } from "./fixtures/payment-project.js";
import { providerProbeConfiguration } from "./fixtures/provider-probe-env.js";
import {
  paymentGuard,
  claudeRoute,
  oneMessage,
  resultText,
  version,
  type ClaudeRoute,
} from "./fixtures/claude-f2-route.js";

import { assets, type Assets } from "./fixtures/claude-f2-assets.js";
function approved(workspace: string, route: ClaudeRoute) {
  const scope: Scope = {
    workspace,
    sessionId: randomUUID(),
    profiles: [
      {
        id: "claude",
        harness: "claude-code",
        provider: route.protocol,
        model: route.model,
        version,
        capabilities: ["read"],
        concurrency: 1,
        approvalPolicy: "manual",
        workspacePolicy: "exclusive-root",
        rootIdentity: rootIdentity(workspace),
        agentInstanceId: digest([route.endpoint, randomUUID()]),
      },
    ],
  };
  const step: PlanStep = {
    stepId: "guard",
    title: "Duplicate guard",
    description: `Fill the blank line in settle with ONE JavaScript statement. Call the imported seen function with id to check for duplicates before credit(id). Output the missing statement ONLY. Use a one-line if, no braces, single quotes and semicolon. Return the string duplicate for already seen IDs. No markdown, tools or explanation.\n${service(false)}`,
    executorProfileId: "claude",
    workspaceScope: [],
    allowedCapabilities: ["read"],
    expectedArtifacts: [],
    acceptanceCriteria: ["Only the missing guard"],
    timeout: 90,
    retryPolicy: { maxRetries: 0 },
    dependsOn: [],
  };
  const draft = { summary: "F2 payment callback", steps: [step], risks: [] };
  const rejected = revise(draft, scope, "fixture");
  const refusal = reviewPlan(
    { revision: rejected },
    scope,
    rejected.revisionId,
    rejected.hash,
    "rejected",
  );
  assert.throws(
    () => admit({ revision: rejected, review: refusal }, scope),
    /plan_not_approved/,
  );
  const revision = revise(draft, scope, "fixture", rejected);
  const { hash, revisionId } = revision;
  assert.throws(() => admit({ revision }, scope), /plan_not_approved/);
  const review = reviewPlan({ revision }, scope, revisionId, hash, "approved");
  const view = { revision, review };
  assert.throws(
    () =>
      admit(view, {
        ...scope,
        profiles: [{ ...scope.profiles[0], model: "wrong" }],
      }),
    /plan_hash_mismatch/,
  );
  assert.throws(
    () => reviewPlan(view, scope, revisionId, hash, "approved"),
    /stale_review/,
  );
  return () => admit(view, scope).steps[0].description;
}
async function execute(
  a: Assets,
  route: ClaudeRoute,
  signal: AbortSignal,
  request: typeof fetch,
) {
  const cwd = a.workspace;
  const verify = approved(cwd, route);
  const prompt = verify();
  const executable = resolveExecutable("claude", process.env, cwd);
  const env = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
    CLAUDE_CONFIG_DIR: join(cwd, "config"),
    TMPDIR: cwd,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
  };
  const check = a.plan("cli_version", executable);
  const output = execFileSync(executable, ["--version"], {
    cwd,
    env,
    timeout: 5000,
    maxBuffer: 4096,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  check({ status: "removed" });
  assert(output.trim() === `${version} (Claude Code)`);
  const listener = a.plan("loopback", "127.0.0.1:0");
  const gateway = await oneMessage(route, prompt, signal, request);
  try {
    listener({ status: "created", locator: gateway.base });
    signal.throwIfAborted();
    const receipt = a.plan("claude_process", executable);
    const child = spawn(
      executable,
      [
        "--bare",
        "--restricted",
        "-p",
        "--output-format",
        "json",
        "--permission-mode",
        "dontAsk",
        "--tools",
        "",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--disable-slash-commands",
        "--system-prompt",
        "Solve only the supplied code exercise.",
        "--model",
        route.model,
      ],
      {
        cwd,
        env: {
          ...env,
          ANTHROPIC_BASE_URL: gateway.base,
          ANTHROPIC_API_KEY: gateway.token,
        },
        detached: true,
        shell: false,
        stdio: "pipe",
      },
    );
    const exit = once(child, "close");
    child.stderr.resume();
    child.stdin.on("error", () => {});
    if (!child.pid) {
      await exit;
      throw Error("spawn_failed");
    }
    const identity = {
      pid: child.pid,
      processGroupId: child.pid,
      parentPid: process.pid,
      executable,
      cwd,
      version,
      startedAt: new Date().toISOString(),
    };
    const group = captureGroup(identity);
    try {
      receipt({ status: "created", expectedIdentity: identity });
      let stdout = "";
      child.stdout.setEncoding("utf8");
      const overflow = new AbortController();
      child.stdout.on("data", (data: string) => {
        if (stdout.length + data.length > 131072) overflow.abort();
        else stdout += data;
      });
      signal.throwIfAborted();
      assert(verify() === prompt);
      child.stdin.end(prompt);
      const active = AbortSignal.any([signal, overflow.signal]);
      active.throwIfAborted();
      const closed = await Promise.race([exit, once(active, "abort")]);
      active.throwIfAborted();
      console.log("cli exit", closed[0]);
      assert(closed[0] === 0);
      assert.deepEqual(gateway.counts, {
        forwarded: 1,
        status: 200,
        rejected: 0,
        completed: 1,
      });
      return resultText(JSON.parse(stdout), route.model);
    } finally {
      assert(await stopProcessTree(child, identity, group));
      receipt({ status: "removed" });
    }
  } finally {
    await gateway.close();
    listener({ status: "removed" });
    console.log("messages", gateway.counts);
  }
}
function payment(a: Assets, v2: boolean, candidate: string) {
  const fixed = paymentFiles(v2);
  assert(candidate === fixed["service.mjs"]);
  const cwd = join(a.workspace, v2 ? "v2" : "v1");
  const receipt = a.plan(v2 ? "test_v2" : "test_v1", cwd);
  mkdirSync(cwd, { mode: 0o700 });
  receipt({
    status: "created",
    expectedIdentity: { identity: rootIdentity(cwd) },
  });
  const files = new ApprovedFiles(cwd);

  for (const [file, text] of Object.entries(fixed))
    files.create(file, file === "service.mjs" ? candidate : text);
  testPayment(cwd, v2);
  console.log("service SHA256", checksum(files.read("service.mjs").text));
  receipt({ status: "removed" });
}
async function run() {
  assert(process.platform === "darwin");
  const args = process.argv.slice(2);
  const chat = args.length === 1 && args[0] === "--live-chat";
  const live = chat || (args.length === 1 && args[0] === "--live");
  assert(live || !args.length);
  const { api2, key2, model2 } = providerProbeConfiguration(live);
  assert(api2 && key2 && model2);
  const route: ClaudeRoute = {
    ...claudeRoute({
      api2,
      key2,
      model2: live ? model2 : "deepseek-offline",
    }),
    protocol: chat ? "api2-chat" : live ? "api2-messages" : "offline",
  };
  const a = assets();
  const stop = new AbortController();
  const cancel = () => stop.abort();
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  try {
    console.log(chat ? "live-chat" : live ? "live" : "synthetic", version);
    payment(a, false, service(false));
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(90000)]);
    const line = await execute(
      a,
      route,
      signal,
      live && !chat ? fetch : chatBridge(route, chat, signal),
    );
    signal.throwIfAborted();
    const candidate = service(false).replace(
      "\n\n  credit",
      () => `\n  ${paymentGuard(line)}\n  credit`,
    );
    payment(a, true, candidate);
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
    a.close();
  }
}
run().catch((e) => {
  console.error(
    "claude_f2_failed",
    e instanceof Error &&
      [
        "candidate_mismatch",
        "cleanup_failed",
        "invalid_cli_result",
        "invalid_route",
      ].includes(e.message)
      ? e.message
      : "contract_or_runtime",
  );
  process.exitCode = 1;
});
