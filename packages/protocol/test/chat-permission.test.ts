import assert from "node:assert/strict";
import test from "node:test";
import {
  chatPermissionModes,
  supportedChatPermissions,
  isCoraxCommand,
  remoteRef,
} from "../src/index.js";
test("only an instance-bound native chat accepts a permission choice", () => {
  const permission = {
    mode: "full-access",
    instanceId: "codex:" + "a".repeat(32),
  };
  const base = {
    type: "turn.send",
    sessionId: "s",
    messageId: "m",
    historySource: "corax",
    main: "codex",
    text: "inspect",
    permission,
  };
  for (const mode of chatPermissionModes)
    assert(isCoraxCommand({ ...base, permission: { ...permission, mode } }));
  for (const patch of [
    {
      main: remoteRef("12345678-1234-1234-1234-123456789abc", "claude-sonnet"),
    },
    { main: undefined },
    { historySource: undefined },
    { messageId: undefined },
    { text: "/compact" },
    { text: "/plan review" },
    { text: "/corax orchestrate review" },
    { text: "/skill demo" },
    ...[
      null,
      "full-access",
      { ...permission, instanceId: "codex:unknown" },
      { ...permission, mode: "read-only" },
      { ...permission, mode: "on-request" },
      { ...permission, instanceId: "claude:" + "a".repeat(32) },
      { ...permission, mode: "bypassPermissions" },
      { ...permission, sandbox: "dangerFullAccess" },
    ].map((permission) => ({ permission })),
  ])
    assert(!isCoraxCommand({ ...base, ...patch }), JSON.stringify(patch));
});
test("Gemini permission choices bind only to a remote Gemini selection", () => {
  const id = "gemini:" + "b".repeat(32);
  const main = remoteRef(
    "22345678-1234-1234-1234-123456789abc",
    "gemini-2.5-pro",
  );
  for (const text of ["inspect", "/plan inspect"]) {
    assert(
      isCoraxCommand({
        type: "turn.send",
        sessionId: "s",
        messageId: "m",
        historySource: "corax",
        main,
        text,
        permission: { instanceId: id, mode: "approval-required" },
      }),
    );
  }
  assert(
    !isCoraxCommand({
      type: "turn.send",
      sessionId: "s",
      messageId: "m",
      historySource: "corax",
      main: "codex",
      text: "inspect",
      permission: { instanceId: id, mode: "approval-required" },
    }),
  );
});

test("Codex relay permission is bound to an explicit project chat target", () => {
  const station = "12345678-1234-1234-1234-123456789abc";
  const main = remoteRef(station, "gpt-5.4", "codex");
  const instanceId = "codex-relay:" + "a".repeat(32);
  const base = {
    type: "turn.send",
    sessionId: "s",
    historySource: "corax",
    messageId: "m",
    main,
    text: "inspect",
    permission: { mode: "approval-required", instanceId },
  };
  for (const mode of chatPermissionModes)
    assert(isCoraxCommand({ ...base, permission: { mode, instanceId } }));
  for (const patch of [
    { main: "codex" },
    { main: remoteRef(station, "gpt-5.4") },
    { main: remoteRef(station, "gpt-5.4", "claude-code") },
    { executor: main },
    { retryOf: "prior" },
    { text: "/skill test" },
    { text: "/plan inspect" },
    { text: "/corax orchestrate task" },
    { historySource: undefined },
    { messageId: undefined },
  ])
    assert(!isCoraxCommand({ ...base, ...patch }), JSON.stringify(patch));
});

test("Gemini omits unsupported Auto and respects a restricted workspace", () => {
  const profile = {
    version: 1,
    runtime: "gemini",
    runtimeVersion: "0.73.0",
    instanceId: "gemini:" + "a".repeat(32),
    capabilities: ["chatPermissions", "approvals", "readOnly"],
  } satisfies import("../src/index.js").AgentProfile;
  assert.deepEqual(supportedChatPermissions(profile), ["approval-required"]);
  assert.deepEqual(
    supportedChatPermissions({
      ...profile,
      capabilities: [...profile.capabilities, "workspaceWrite"],
    }),
    ["approval-required", "auto-accept-edits", "full-access"],
  );
  assert.deepEqual(
    supportedChatPermissions({ ...profile, runtimeVersion: "unknown" }),
    [],
  );
  const main = remoteRef(
    "12345678-1234-1234-1234-123456789abc",
    "gemini-2.5-pro",
    "gemini",
  );
  const base = {
    type: "turn.send",
    main,
    sessionId: "s",
    messageId: "m",
    historySource: "corax",
    text: "inspect",
  };
  assert(
    !isCoraxCommand({
      ...base,
      permission: { mode: "auto", instanceId: profile.instanceId },
    }),
  );
  assert(
    !isCoraxCommand({
      ...base,
      permission: {
        mode: "full-access",
        instanceId: "claude:" + "b".repeat(32),
      },
    }),
  );
});
