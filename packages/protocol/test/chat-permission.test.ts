import assert from "node:assert/strict";
import test from "node:test";
import {
  chatPermissionModes,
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
