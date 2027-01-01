import test from "node:test";
import assert from "node:assert/strict";
import { defaultPolicy, remoteRef, routePrompt } from "@corax/protocol";
import {
  commandPanel,
  commandMenuQuery,
  isCommandMenu,
  taskBody,
} from "../src/features/workbench/local-commands.js";
import {
  canSubmitAgent,
  composerAgent,
} from "../src/features/workbench/composer-agent.js";

const provider = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "Fixture",
  baseUrl: "https://fixture.invalid",
  models: ["same"],
};
const main = remoteRef(provider.id, "same");
const settings = { providers: [provider], pending: false, plan: "", exec: "" };

test("the permission menu distinguishes ordinary native turns from read-only modes and delegated work", () => {
  const ordinary = (text: string, selected = "codex") =>
    composerAgent(text, selected, true, settings, {
      ...defaultPolicy,
      mode: "auto",
    }).ordinaryNative;
  for (const text of [
    "/plan read",
    "/compact",
    "/skill review inspect",
    "/corax orchestrate work",
    "分别检查 两个目录",
    "@codex change",
  ])
    assert(!ordinary(text));
  assert(!ordinary("ordinary", main));
  assert(!ordinary("ordinary", ""));
  assert(ordinary("> /plan example"));
  assert(ordinary("普通问题"));
});

test("native slash commands pass through only to Codex while Corax-owned commands stay blocked", () => {
  for (const recipient of ["codex", main]) {
    const state = (text: string) =>
      composerAgent(text, recipient, true, settings, {
        ...defaultPolicy,
        mode: "auto",
      });
    for (const text of ["/model other", " \n/resume"]) {
      assert(state(text).unsupported);
      assert(!canSubmitAgent(state(text)));
      assert(canSubmitAgent(state("> " + text)));
    }
    const nativeCommand = state("/review this change");
    assert.equal(nativeCommand.route, "native");
    assert.equal(canSubmitAgent(nativeCommand), recipient === "codex");
    assert(canSubmitAgent(state("/tmp/readme.md")));
  }
  assert(canSubmitAgent(composerAgent("/new-chat /corax stop", "codex", true)));
});

test("compaction needs an eligible live Codex conversation and a standalone command", () => {
  const draft = (text: string, agent = "codex", ready = true) =>
    composerAgent(text, agent, false, settings, defaultPolicy, ready);
  assert(canSubmitAgent(draft("  /compact \n")));
  assert(!canSubmitAgent(draft("/compact", main)));
  assert(!canSubmitAgent(draft("/compact", "codex", false)));
  assert(!canSubmitAgent(draft("/compact\nnew task")));
  assert(!canSubmitAgent(draft("/compact"), "executor"));
  assert.equal(draft("> /compact").route, "native");
});

test("invalid addresses and commands cannot trigger a handoff, even on form submission", () => {
  for (const text of [
    "@codex",
    "@missing task",
    "@codex @executor task",
    "@codex @",
    "@codex delegate to",
    "@codex：检查 A",
    "/corax bad",
    "/corax delegate",
    "/corax parallel @missing task",
    "请委派给",
    "delegate to",
  ]) {
    const state = composerAgent(text, main, false, settings, defaultPolicy);
    assert.ok(state.invalid && !canSubmitAgent(state), text);
  }
  const agent = (text: string) =>
    composerAgent(
      text,
      main,
      false,
      { ...settings, exec: "chosen" },
      defaultPolicy,
    );
  assert.equal(canSubmitAgent(agent("@executor check")), false);
  assert.equal(canSubmitAgent(agent("@executor check"), "old"), false);
  assert.ok(canSubmitAgent(agent("@executor check"), "chosen"));
  assert.ok(canSubmitAgent(agent("请委派：检查"), "chosen"));
  for (const text of [
    "@codex check",
    "分别检查 A",
    "reply",
    "> @missing task",
  ]) {
    assert.equal(canSubmitAgent(agent(text), "chosen"), false);
    assert.ok(canSubmitAgent(agent(text)));
  }
});

test("unavailable project policy blocks only policy-dependent requests", () => {
  for (const text of ["分别检查 A", "parallelize A"]) {
    const state = composerAgent(text, "codex", true, settings);
    assert.equal(state.input.intent, "unknown");
    assert.equal(canSubmitAgent(state), false);
  }
  for (const text of [
    "/plan 分别检查 A",
    "这次自己做：分别检查 A",
    "Do it yourself: parallelize A",
    "reply",
  ]) {
    assert.ok(canSubmitAgent(composerAgent(text, "codex", true)));
  }
});

test("a removed text agent cannot be silently replaced by a same-name model or Codex", () => {
  const other = { ...provider, id: provider.id.replaceAll("1", "2") };
  for (const catalog of [
    undefined,
    { ...settings, providers: [other] },
    { ...settings, providers: [{ ...provider, models: ["new"] }] },
  ]) {
    for (const draft of [
      "reply",
      "@executor check",
      "/corax orchestrate check",
    ]) {
      const state = composerAgent(draft, main, true, catalog);
      assert.ok(
        state.textOnly && state.missing && state.blocked && !state.plan,
      );
    }
    for (const cmd of ["agents", "workflow", "summary", "status", "stop"])
      assert.equal(
        composerAgent(`/corax ${cmd}`, main, true, catalog).blocked,
        false,
      );
    assert.equal(composerAgent("reply", "codex", true, catalog).blocked, false);
  }
});

test("unsupported leading commands are blocked before handoff; quoted text stays text", () => {
  for (const cmd of ["/plan task", "/review", " /compact", "\n/skill review"]) {
    assert.ok(composerAgent(cmd, main, true, settings).blocked);
    assert.equal(
      composerAgent(`> ${cmd}`, main, true, settings).blocked,
      false,
    );
  }
  assert.ok(composerAgent("/plan task", "codex", false).blocked);
  assert.equal(composerAgent("/plan task", "codex", true).blocked, false);
  assert.equal(composerAgent("/skill review", "codex", false).blocked, false);
  assert.equal(
    composerAgent("/corax orchestrate check", main, true, settings).blocked,
    false,
  );
});

test("stop is never an ordinary idle submission, even with no model catalog", () => {
  for (const selected of [main, "codex"]) {
    const stop = composerAgent("  /corax stop\n", selected, true);
    assert.equal(stop.route, "stop");
    assert.equal(canSubmitAgent(stop), false);
    assert.equal(
      composerAgent("> /corax stop", selected, true, settings).route,
      "native",
    );
  }
});

test("command menu only wraps plain drafts and resolves the same four local views as typing", () => {
  for (const draft of [
    "/plan task",
    "/review",
    "/skill review",
    "/unknown",
    "@codex go",
    "@missing go",
    "请帮我编排 A",
    "/corax stop",
    "/corax parallel go",
  ])
    assert.equal(taskBody(draft), undefined, draft);
  for (const draft of ["", "  保留原文\n", "> /plan task", "explain @codex"])
    assert.equal(taskBody(draft), draft);
  assert.equal(taskBody(" /compact"), "");
  assert.equal(taskBody("  /corax "), undefined);
  for (const [cmd, panel] of Object.entries({
    status: "activity",
    agents: "agents",
    workflow: "workflow",
    summary: "implementation",
  }))
    assert.equal(commandPanel(routePrompt("/corax " + cmd)), panel);
  for (const draft of [
    "/corax stop",
    "/corax",
    "/corax delegate go",
    "> /corax status",
  ])
    assert.equal(commandPanel(routePrompt(draft)), undefined);
  assert.equal(commandMenuQuery("/"), "");
  assert.equal(commandMenuQuery("/comp"), "comp");
  assert.equal(commandMenuQuery("/review task"), undefined);
  assert.equal(commandMenuQuery("/tmp/report.ts"), undefined);
  assert.equal(isCommandMenu("/compact"), true);
  assert.equal(isCommandMenu("/review"), false);
  assert.equal(isCommandMenu("/unknown"), false);
  assert.equal(taskBody("/compact"), "");
  assert.equal(taskBody("/review"), undefined);
});

test("two selected executors require explicit delegation and both exact catalog identities", () => {
  const other = { ...provider, id: provider.id.replaceAll("1", "2") };
  const second = remoteRef(other.id, "same");
  const both = { ...settings, providers: [provider, other], exec: main };
  const state = (draft: string) =>
    composerAgent(draft, "codex", true, both, defaultPolicy);
  const explicit = state("@executor review");
  assert(canSubmitAgent(explicit, main, second, both));
  assert(canSubmitAgent(explicit, main, undefined, both));
  assert(!canSubmitAgent(explicit, undefined, second, both));
  assert(!canSubmitAgent(explicit, main, main, both));
  for (const p of [provider, other])
    assert(
      !canSubmitAgent(explicit, main, second, { ...both, providers: [p] }),
    );
  for (const draft of ["/plan review", "@codex review", "review"])
    assert(!canSubmitAgent(state(draft), main, second, both));
});

test("permission menu follows the selected Codex relay and ordinary chat scope", () => {
  const ref = remoteRef(provider.id, "same", "codex");
  const routing: import("@corax/protocol").ModelRouting = {
    version: 1,
    revision: provider.id,
    available: ["codex"],
    checks: [
      {
        model: "same",
        requestId: provider.id,
        status: "passed",
        agents: ["codex"],
      },
    ],
    codexProfile: {
      version: 1,
      instanceId: "codex-relay:" + "a".repeat(32),
      runtime: "codex",
      runtimeVersion: "0.180.0",
      capabilities: ["approvals", "chatPermissions", "readOnly"],
    },
  };
  const available = (text: string, target = ref) =>
    composerAgent(
      text,
      target,
      false,
      { ...settings, providers: [{ ...provider, routing }] },
      defaultPolicy,
    ).ordinaryNative;
  assert(available(""));
  assert(available("inspect"));
  for (const text of [
    "/plan review",
    "/skill test",
    "/compact",
    "/corax orchestrate work",
  ])
    assert(!available(text));
  assert(!available("inspect", main));
  assert(!available("inspect", remoteRef(provider.id, "other", "codex")));
  routing.codexProfile!.runtimeVersion = "unknown";
  assert(!available("inspect"));
  delete routing.codexProfile;
  assert(!available("inspect"));
});

test("project-only runtimes stay out of orchestration and detached conversations", () => {
  for (const agent of ["grok-build", "antigravity"] as const) {
    const grok = agent === "grok-build";
    const model = grok ? "grok-4.6" : "gemini-4-neon";
    const ref = remoteRef(provider.id, model, agent);
    const profile: import("@corax/protocol").AgentProfile = {
      version: 1,
      instanceId: agent + ":" + "a".repeat(32),
      runtime: agent,
      runtimeVersion: grok ? "1.0.112" : "1.6.7",
      capabilities: grok
        ? ["approvals", "chatPermissions", "workspaceWrite"]
        : ["readOnly", "stream", "interrupt"],
    };
    const routing: import("@corax/protocol").ModelRouting = {
      version: 1,
      revision: provider.id,
      available: [agent],
      checks: [
        { model, requestId: provider.id, status: "passed", agents: [agent] },
      ],
      ...(grok ? { grokProfile: profile } : { antigravityProfile: profile }),
    };
    const catalog = {
      ...settings,
      providers: [{ ...provider, models: [model], routing }],
      exec: ref,
    };
    const draft = (text: string, project = true) =>
      composerAgent(text, ref, false, catalog, defaultPolicy, false, project);
    assert.ok(draft("hello").ordinaryNative && canSubmitAgent(draft("hello")));
    assert.ok(!canSubmitAgent(draft("hello", false)));
    assert.ok(canSubmitAgent(draft("/corax status", false)));
    for (const text of [
      "/plan check",
      "@codex review",
      "@executor check",
      "/corax orchestrate review",
      "/compact",
    ])
      assert.ok(!canSubmitAgent(draft(text)), text);
    assert.equal(
      composerAgent("@executor review", "codex", true, catalog, defaultPolicy)
        .candidate,
      undefined,
    );
  }
});
