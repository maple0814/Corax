import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  isCoraxCommand,
  emptyManagedSettings,
  isManagedSettings,
  remoteRef,
  isDeskRequest,
  isRuntimeResources,
} from "@corax/protocol";
import { assist, validateManagedChange } from "../src/providers/managed.js";
import { relayFlags } from "../src/codex/relay-flags.js";
import { protectToolOutputs } from "../src/extensions/output-policy.js";

const first = remoteRef(randomUUID(), "gpt-5.4", "codex");
const second = remoteRef(randomUUID(), "gpt-5.4", "codex");
const profile = {
  id: randomUUID(),
  target: first,
  name: "Review",
  enabled: true,
  requireApproval: true,
  readOnlyWorkflows: true,
  idleSeconds: 30,
  disabledMcp: ["files"],
};
const config = {
  ...emptyManagedSettings(),
  profiles: [profile],
  tool: first,
  summary: second,
  fallback: second,
};
test("managed profiles restrict routes, configuration keys and permission overrides", () => {
  assert(isManagedSettings(config));
  assert.throws(
    () =>
      validateManagedChange(config, undefined, (target) => target === first),
    /model_not_available/,
  );
  for (const extra of [
    { idleSeconds: 0 },
    { disabledMcp: ["test.foo"] },
    { disabledMcp: ["__proto__"] },
    { reviewSource: "builtin" },
    { bypass: true },
  ])
    assert(
      !isManagedSettings({ ...config, profiles: [{ ...profile, ...extra }] }),
    );
  const other = { ...profile, id: randomUUID(), name: "Second" };
  assert(!isManagedSettings({ ...config, profiles: [profile, other] }));
  assert(
    isManagedSettings({
      ...config,
      profiles: [profile, { ...other, target: second }],
    }),
  );
  const relay = {
    base: "http://127.0.0.1:5000",
    model: "gpt-5.4",
    provider: "corax",
  };
  assert(
    relayFlags({ ...relay, disabledMcp: profile.disabledMcp }).includes(
      "mcp_servers.files.enabled=false",
    ),
  );
  assert.throws(
    () => relayFlags({ ...relay, disabledMcp: ["a.b"] }),
    /provider_invalid/,
  );
});
test("auxiliary model requires the exact site and revision before and after sending", async () => {
  const settings = validateManagedChange(config, undefined, () => true);
  const request = {
    kind: "assist",
    role: "summary",
    ref: second,
    input: "仅这段材料",
    revision: 1,
  } as const;
  assert(isDeskRequest(request));
  assert(!isDeskRequest({ ...request, input: "" }));
  let calls = 0;
  const respond = async (prompt: string) => {
    calls++;
    assert(prompt.endsWith(JSON.stringify({ input: request.input })));
    return "done";
  };
  for (const patch of [
    { ref: first },
    { revision: 0 },
    { role: "tool" as const },
  ])
    await assert.rejects(
      assist({ ...request, ...patch }, () => settings, respond),
      /desk_conflict/,
    );
  assert.equal(calls, 0);
  assert.deepEqual(await assist(request, () => settings, respond), {
    kind: "assist",
    ref: second,
    role: "summary",
    output: "done",
  });
  await assert.rejects(
    assist(
      request,
      () => settings,
      async () => {
        settings.revision++;
        return "late";
      },
    ),
    /desk_conflict/,
  );
});
test("managed runtime resource controls require a valid generation and session", () => {
  const generation = randomUUID();
  const command = {
    type: "runtime.control",
    sessionId: randomUUID(),
    threadId: randomUUID(),
    generation,
    action: "release",
  };
  assert(isCoraxCommand(command));
  assert(!isCoraxCommand({ ...command, action: "kill" }));
  assert(!isCoraxCommand({ ...command, generation: "" }));
  const row = {
    kind: "mcp",
    state: "idle",
    startedAt: 10,
    expiresAt: 30,
    generation,
  };
  assert(isRuntimeResources([row]));
  assert(!isRuntimeResources([row, row]));
  assert(!isRuntimeResources([{ ...row, expiresAt: 9 }]));
});
test("tool output policy preserves call identities and filters three native protocols", () => {
  const sensitive = "private-value";
  const outputs = {
    responses: {
      input: [
        {
          type: "function_call_output",
          call_id: "call-item",
          output: JSON.stringify({ cookie: sensitive }),
        },
      ],
    },
    messages: {
      messages: [
        {
          content: [
            {
              type: "mcp_tool_result",
              tool_use_id: "call-item",
              content: [{ type: "text", text: "token=" + sensitive }],
            },
          ],
        },
      ],
    },
    gemini: {
      contents: [
        {
          parts: [
            {
              functionResponse: {
                id: "call-item",
                response: { password: sensitive },
              },
            },
          ],
        },
      ],
    },
  };
  for (const kind of ["responses", "messages", "gemini"] as const) {
    const payload = outputs[kind];
    assert.throws(
      () => protectToolOutputs(payload, kind),
      /mcp_output_invalid/,
    );
    assert(protectToolOutputs(payload, kind, "redact"));
    const body = JSON.stringify(payload);
    assert(!body.includes(sensitive));
    assert(body.includes("[REDACTED]"));
    assert(body.includes("call-item"));
  }
});
test("tool output rejects oversize, binary and excessively nested data even in redact mode", () => {
  const item = (output: unknown) => ({ type: "mcp_call_output", output });
  let nested: unknown = "deep";
  for (let i = 0; i < 14; i++) nested = [nested];
  for (const bad of [
    nested,
    "中".repeat(11000),
    [{ type: "image" }],
    { blob: "data" },
    null,
    "embedded\0byte",
  ])
    assert.throws(
      () => protectToolOutputs({ input: [item(bad)] }, "responses", "redact"),
      /mcp_output_invalid/,
    );
  const input = Array.from({ length: 5 }, () => item("a".repeat(30000)));
  assert.throws(
    () => protectToolOutputs({ input }, "responses"),
    /mcp_output_invalid/,
  );
  assert(
    !protectToolOutputs(
      { input: [{ role: "user", content: "hello" }, item("ok")] },
      "responses",
    ),
  );
});
