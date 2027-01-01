import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeCoraxRequestEnvelope,
  isCoraxCommandResultEnvelope,
  isAgentProfile,
  isAgentBinding,
  isCoraxEvent,
  isBootstrap,
  supports,
  type AgentProfile,
  workbenchCapabilities,
  isDeskResult,
  isExtensionReport,
  matchesResultTarget,
  discoveryKey,
} from "../src/index.js";

test("bootstrap scope distinguishes application provider connections from workspace runners", () => {
  const bootstrap = {
    version: "0.9.0",
    protocolVersion: 1,
    secretBearing: true,
    token: "0".repeat(48),
    port: 4310,
    workspace: "/private/.corax",
    instanceId: "dev-provider",
    codexVersion: "unknown",
    scope: "corax",
  };
  assert(isBootstrap(bootstrap));
  assert(isBootstrap({ ...bootstrap, scope: "workspace" }));
  assert(isBootstrap({ ...bootstrap, scope: "unassociated" }));
  assert(!isBootstrap({ ...bootstrap, scope: "other" }));
});

test("thread model snapshots are optional and require a scoped native selection", () => {
  const result = {
    version: 1,
    kind: "result",
    ok: true,
    requestId: "r",
    sessionId: "s",
    threadId: "t",
  };
  assert(isCoraxCommandResultEnvelope(result));
  const snapshot = {
    ...result,
    nativeSelection: { id: "org/model", effort: "high" },
  };
  assert(isCoraxCommandResultEnvelope(snapshot));
  assert(
    isCoraxCommandResultEnvelope({ ...result, nativeSelection: { id: "m" } }),
  );
  for (const patch of [
    { ok: false },
    { threadId: undefined },
    { sessionId: undefined },
    { nativeSelection: { id: "remote:other" } },
    { nativeSelection: { id: "api:deepseek" } },
    { nativeSelection: { id: "m", effort: "unknown" } },
    { nativeSelection: { id: "m", grant: true } },
  ])
    assert(!isCoraxCommandResultEnvelope({ ...snapshot, ...patch }));
});

test("v1 event replay and additive metadata remain compatible, command authority is closed", () => {
  assert.ok(
    isCoraxEvent({
      version: 1,
      eventId: "e",
      seq: 1,
      type: "session.started",
      sessionId: "s",
      occurredAt: new Date().toISOString(),
      payload: {},
    }),
  );
  const request = {
    version: 1,
    requestId: "q",
    command: { type: "agent.profile" },
  };
  assert.deepEqual(
    decodeCoraxRequestEnvelope({ ...request, annotation: 42 }),
    request,
  );
  for (const input of [
    { ...request, version: 2 },
    { ...request, requestId: "x".repeat(129) },
    { ...request, command: { type: "agent.profile", workspaceWrite: true } },
    {
      ...request,
      command: {
        type: "turn.send",
        text: "x",
        sessionId: "s",
        permissions: "all",
      },
    },
  ])
    assert.equal(decodeCoraxRequestEnvelope(input), undefined);
});

test("P0 discovery, extension health and runtime status are additive and bounded", () => {
  const old = {
    kind: "discover",
    items: [
      {
        agent: "Codex",
        type: "skill",
        name: "review",
        source: ".codex/skills",
      },
    ],
    partial: false,
  };
  assert(isDeskResult(old));
  const item = old.items[0];
  const key = discoveryKey(item);
  for (const invalid of [
    { key: [key] },
    { key: 1234567890123456 },
    { scope: "outside" },
    { owner: "x".repeat(129) },
    { extra: true },
  ])
    assert(!isDeskResult({ ...old, items: [{ ...item, ...invalid }] }));
  assert(!isDeskResult({ ...old, items: [item, { ...item, key }] }));
  assert(
    !isDeskResult({
      ...old,
      items: [
        { ...item, key },
        { ...item, name: "other", key },
      ],
    }),
  );
  assert(
    isDeskResult({
      ...old,
      items: [
        {
          ...old.items[0],
          key: "0123456789abcdef",
          scope: "device",
          owner: "Codex",
        },
      ],
    }),
  );
  assert(
    !isDeskResult({
      ...old,
      items: [{ ...old.items[0], key: "bad" }],
    }),
  );
  const report = {
    state: "active",
    clients: 0,
    result: "ready",
    controls: { skill: true, mcp: false },
    health: { status: "healthy", issues: [] },
  };
  assert(isExtensionReport(report));
  assert(
    !isExtensionReport({
      ...report,
      health: { status: ["healthy"], issues: [] },
    }),
  );
  assert(
    !isExtensionReport({
      ...report,
      health: { status: "healthy", issues: ["blocked"] },
    }),
  );
  assert(
    !isExtensionReport({
      ...report,
      health: {
        status: "attention",
        issues: ["mcp_check_failed", "mcp_check_failed"],
      },
    }),
  );
  const result = {
    version: 1,
    kind: "result",
    ok: true,
    requestId: "runtime",
    sessionId: "s",
    threadId: "t",
    status: "running",
    runtime: {
      version: 1,
      backgroundTasks: 0,
      mcpSessions: 1,
      childAgents: 2,
      approvals: 0,
      userInputs: 0,
      reclaim: "deferred",
    },
  } as const;
  assert(isCoraxCommandResultEnvelope(result));
  assert(
    matchesResultTarget(
      { type: "session.status", sessionId: "s", threadId: "t" },
      result,
    ),
  );
  assert(
    !matchesResultTarget(
      { type: "session.status", sessionId: "s", threadId: "other" },
      result,
    ),
  );
  assert(
    !matchesResultTarget(
      { type: "session.open", sessionId: "s" },
      { ...result, readOnly: false },
    ),
  );
  assert(!isCoraxCommandResultEnvelope({ ...result, sessionId: undefined }));
  for (const invalid of [
    { nativeSessions: 6 },
    { approvals: -1 },
    { childAgents: 257 },
    { mcpSessions: 0.1 },
    { reclaim: ["ready"] },
    { extra: 1 },
  ])
    assert(
      !isCoraxCommandResultEnvelope({
        ...result,
        runtime: { ...result.runtime, ...invalid },
      }),
    );
});
test("UI rejects unknown capability contracts, malformed bindings and implicit grants", () => {
  const profile: AgentProfile = {
    version: 1,
    runtime: "codex",
    runtimeVersion: "0.177.4",
    instanceId: "a",
    capabilities: ["readOnly", "history", "resume"],
  };
  const result = {
    version: 1,
    kind: "result",
    ok: true,
    requestId: "r",
    profile,
  };
  assert.ok(isCoraxCommandResultEnvelope(result));
  assert.ok(supports(profile, "resume"));
  assert.equal(supports(profile, "workspaceWrite"), false);
  for (const patch of [
    { version: 2 },
    { runtimeVersion: 0 },
    { instanceId: "a".repeat(129) },
    { capabilities: ["workspaceWrite"] },
    { capabilities: ["resume"] },
    { capabilities: ["superpower"] },
    { capabilities: ["history", "history"] },
    { allow: true },
  ])
    assert.equal(
      isCoraxCommandResultEnvelope({
        ...result,
        profile: { ...profile, ...patch },
      }),
      false,
    );
  const binding = {
    version: 1,
    conversationId: "c",
    nativeId: "n",
    generation: 1,
    instanceId: "a",
    state: "invalid",
    persistence: "legacy",
  };
  assert.ok(isAgentBinding(binding));
  assert.equal(isAgentBinding({ ...binding, state: "active" }), false);
  assert.equal(isAgentBinding({ ...binding, generation: 0 }), false);
});

test("every declared workbench capability has a valid profile contract and only explicit dependencies", () => {
  const profile = {
    version: 1,
    runtime: "codex",
    runtimeVersion: "0.177.4",
    instanceId: "codex:fixture",
  } as const;
  const prerequisites = {
    resume: "history",
    workspaceWrite: "approvals",
  } as const;

  for (const capability of workbenchCapabilities) {
    const required = prerequisites[capability as keyof typeof prerequisites];
    assert.equal(
      isAgentProfile({ ...profile, capabilities: [capability] }),
      required === undefined,
      capability,
    );
    assert.equal(
      isAgentProfile({
        ...profile,
        capabilities: [capability, ...(required ? [required] : [])],
      }),
      true,
      capability,
    );
  }

  assert(
    isAgentProfile({ ...profile, capabilities: [...workbenchCapabilities] }),
  );
  assert.equal(
    isAgentProfile({
      ...profile,
      capabilities: workbenchCapabilities.filter(
        (capability) => capability !== "history",
      ),
    }),
    false,
  );
  assert.equal(
    isAgentProfile({
      ...profile,
      capabilities: workbenchCapabilities.filter(
        (capability) => capability !== "approvals",
      ),
    }),
    false,
  );
});
