import assert from "node:assert/strict";
import test from "node:test";
import { CodexAccount } from "../src/codex/account.js";
import { isAgentAuthStatus } from "@corax/protocol";

test("Codex OAuth exposes a bounded waiting state and accepts only the matching completion", async () => {
  let account: { type: string } | null = null;
  const calls: string[] = [];
  const auth = new CodexAccount(
    async (method) => {
      calls.push(method);
      if (method === "account/read")
        return { account, requiresOpenaiAuth: true };
      if (method === "account/login/start") {
        return {
          type: "chatgpt",
          loginId: "native-login-1",
          authUrl: "https://auth.openai.com/codex/login",
        };
      }
      if (method === "account/login/cancel") return { status: "canceled" };
      throw new Error(method);
    },
    () => true,
    1000,
  );
  assert.deepEqual(
    await auth.execute({
      type: "agent.auth",
      agent: "codex",
      action: "status",
    }),
    {
      ok: true,
      agentAuth: { agent: "codex", state: "signedOut" },
    },
  );
  const started = await auth.execute({
    type: "agent.auth",
    agent: "codex",
    action: "start",
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;
  assert.equal(started.agentAuth.state, "waiting");
  assert.equal("verificationUrl" in started.agentAuth, true);
  assert.equal("userCode" in started.agentAuth, false);
  const status = await auth.execute({
    type: "agent.auth",
    agent: "codex",
    action: "status",
  });
  assert.equal(status.ok, true);
  if (!status.ok) return;
  assert.equal(status.agentAuth.state, "waiting");
  assert.equal("verificationUrl" in status.agentAuth, true);
  assert.equal("userCode" in status.agentAuth, false);
  assert.equal(isAgentAuthStatus(status.agentAuth), true);
  auth.complete({ loginId: "other", success: true });
  assert.equal(
    (
      await auth.execute({
        type: "agent.auth",
        agent: "codex",
        action: "status",
      })
    ).ok,
    true,
  );
  account = { type: "chatgpt" };
  auth.complete({ loginId: "native-login-1", success: true });
  const connected = await auth.execute({
    type: "agent.auth",
    agent: "codex",
    action: "status",
  });
  assert.deepEqual(connected, {
    ok: true,
    agentAuth: { agent: "codex", state: "chatgpt" },
  });
  assert.deepEqual(calls, [
    "account/read",
    "account/read",
    "account/login/start",
    "account/read",
  ]);
});

test("Codex OAuth cancellation is scoped and does not claim success", async () => {
  let canceled = false;
  const auth = new CodexAccount(
    async (method) => {
      if (method === "account/read")
        return { account: null, requiresOpenaiAuth: true };
      if (method === "account/login/start")
        return {
          type: "chatgptDeviceCode",
          loginId: "native-login-2",
          verificationUrl: "https://auth.openai.com/codex/device",
          userCode: "EFGH-5678",
        };
      if (method === "account/login/cancel") {
        canceled = true;
        return { status: "canceled" };
      }
      throw new Error(method);
    },
    () => true,
    1000,
  );
  const started = await auth.execute({
    type: "agent.auth",
    agent: "codex",
    action: "start",
  });
  assert.equal(started.ok, true);
  if (!started.ok || started.agentAuth.state !== "waiting") return;
  const stale = await auth.execute({
    type: "agent.auth",
    agent: "codex",
    action: "cancel",
    attemptId: "00000000-0000-4000-8000-000000000000",
  });
  assert.equal(stale.ok, false);
  const result = await auth.execute({
    type: "agent.auth",
    agent: "codex",
    action: "cancel",
    attemptId: started.agentAuth.attemptId,
  });
  assert.equal(canceled, true);
  assert.deepEqual(result, {
    ok: true,
    agentAuth: { agent: "codex", state: "canceled" },
  });
});
