import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  remoteRef,
  type AgentProfile,
  type ProviderInfo,
  type SessionRuntimeStatus,
  type CoraxCommandResultEnvelope,
} from "@corax/protocol";
import { translate, type TranslationKey } from "../src/i18n/index.js";
import { RuntimeStatus } from "../src/features/workbench/RuntimeStatus.js";
import { watchSessionStatus } from "../src/features/workbench/session-status.js";
import { ModelCapabilities } from "../src/features/studio/ModelCapabilities.js";
import { extensionIssues } from "../src/features/extensions/health.js";

Object.assign(globalThis, { React });
const t = (key: TranslationKey) => translate("zh-CN", key);
const idle: SessionRuntimeStatus = {
  version: 1,
  backgroundTasks: 0,
  mcpSessions: 0,
  childAgents: 0,
  approvals: 0,
  userInputs: 0,
  reclaim: "ready",
};
const result: CoraxCommandResultEnvelope = {
  version: 1,
  kind: "result",
  requestId: "id",
  ok: true,
  sessionId: "s",
  threadId: "t",
  status: "idle",
  runtime: idle,
};

test("runtime strip hides idle and legacy results and renders managed counts and blocked cleanup", () => {
  const render = (status?: SessionRuntimeStatus) =>
    renderToStaticMarkup(React.createElement(RuntimeStatus, { t, status }));
  assert.equal(render(), "");
  assert.equal(render(idle), "");
  assert.match(render({ ...idle, reclaim: "blocked" }), /资源回收受阻/);
  const html = render({
    ...idle,
    backgroundTasks: 2,
    nativeSessions: 1,
    mcpSessions: 1,
    approvals: 1,
    userInputs: 2,
    childAgents: 3,
    reclaim: "deferred",
  });
  for (const label of [
    "后台任务 2",
    "中转会话 1",
    "MCP 会话 1",
    "子 Agent 3",
    "待审批 1",
    "待用户输入 2",
    "资源回收等待中",
  ])
    assert(html.includes(label));
});

test("session refresh follows MCP idle expiry, stops at zero and discards stale replies", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["setTimeout"] });
  const readings: (number | undefined)[] = [];
  const busy = {
    ...result,
    runtime: { ...idle, mcpSessions: 1, reclaim: "deferred" as const },
  };
  let count = 0;
  const runner = {
    connectionGuard: () => () => true,
    command: async () => (++count === 1 ? busy : result),
  };
  const stop = watchSessionStatus(runner, "s", "t", false, (reply) =>
    readings.push(reply?.runtime?.mcpSessions),
  );
  await Promise.resolve();
  ctx.mock.timers.tick(15000);
  await Promise.resolve();
  ctx.mock.timers.tick(15000);
  await Promise.resolve();
  stop();
  assert.deepEqual(readings, [1, 0]);
  assert.equal(count, 2);
  const cancel = watchSessionStatus(runner, "s", "t", true, () =>
    assert.fail("late result"),
  );
  cancel();
  await Promise.resolve();
  let live = true;
  const discard = watchSessionStatus(
    { ...runner, connectionGuard: () => () => live },
    "s",
    "t",
    true,
    () => assert.fail("disconnected result"),
  );
  live = false;
  await Promise.resolve();
  discard();
  assert.equal(count, 4);
});

test("same-name station models use their own runtime and declared permission modes", () => {
  const local: AgentProfile = {
    version: 1,
    instanceId: "codex:" + "1".repeat(32),
    runtime: "codex",
    runtimeVersion: "0.177.4",
    capabilities: ["readOnly", "plan"],
  };
  const a: ProviderInfo = {
    id: "00000000-0000-0000-0000-000000000001",
    name: "Station A",
    baseUrl: "https://a.example",
    models: ["gpt-5.4"],
    routing: {
      version: 1,
      revision: "00000000-0000-0000-0000-000000000002",
      available: ["codex"],
      checks: [
        {
          model: "gpt-5.4",
          agents: ["codex"],
          status: "passed",
          requestId: "00000000-0000-0000-0000-000000000003",
        },
      ],
      codexProfile: {
        ...local,
        instanceId: "codex-relay:" + "2".repeat(32),
        runtimeVersion: "0.180.0",
        capabilities: ["readOnly", "approvals", "chatPermissions", "tools"],
      },
    },
  };
  const b = {
    ...a,
    id: "00000000-0000-0000-0000-000000000004",
    name: "Station B",
    routing: { ...a.routing!, codexProfile: undefined },
  };
  const render = (provider?: ProviderInfo) =>
    renderToStaticMarkup(
      React.createElement(ModelCapabilities, {
        t,
        local,
        provider,
        model: provider
          ? remoteRef(provider.id, "gpt-5.4", "codex")
          : "gpt-5.4",
      }),
    );
  const stationA = render(a);
  const stationB = render(b);
  assert(stationA.includes("Station A") && stationA.includes("0.180.0"));
  assert(
    stationA.includes("请求批准") && stationA.includes("工具调用</dt><dd>支持"),
  );
  assert(
    stationB.includes("Station B") && stationB.includes("权限</dt><dd>未知"),
  );
  assert(stationB.includes("工具调用</dt><dd>未知"));
  assert.doesNotMatch(stationB, /0[.]177[.]4|0[.]180[.]0|请求批准/);
  const native = render();
  assert(native.includes("本机模型目录") && native.includes("0.177.4"));
  assert(native.includes("Plan</dt><dd>支持"));
});

test("legacy blocked reports and explicit MCP check failures yield different actions", () => {
  assert.deepEqual(
    extensionIssues({ state: "blocked", result: "unknown", clients: 0 }),
    ["blocked"],
  );
  assert.deepEqual(
    extensionIssues({
      state: "active",
      result: "failed",
      clients: 0,
      health: { status: "attention", issues: ["mcp_check_failed"] },
    }),
    ["mcp_check_failed"],
  );
  assert.deepEqual(
    extensionIssues({ state: "active", result: "ready", clients: 0 }),
    [],
  );
});
