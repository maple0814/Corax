import assert from "node:assert/strict";
import {
  isApiKey,
  isProviderSettings,
  isRemoteModel,
  providerUrl,
  record,
  remoteRef,
} from "@corax/protocol";
import { projectRoot } from "../../apps/runner/src/config/index.js";
import type { Vault } from "../../apps/runner/src/providers/credentials.js";
import { Providers } from "../../apps/runner/src/providers/service.js";
import { redactSensitiveText } from "../../apps/runner/src/security/redaction.js";
import type { Probe } from "./delegation-runner.js";
import { providerProbeConfiguration } from "./provider-probe-env.js";

export const marker = "CORAX_TOOL_27";
export const constraint = `Remember the public marker ${marker}.`;
export const question =
  "Reply with only the public marker from the approved conversation excerpt.";
const toolName = "corax_read_handoff";
const syntheticCall = {
  type: "function",
  id: "probe_call",
  function: { name: toolName, arguments: "{}" },
};

export function providerToolApi(live: boolean) {
  const { api1, key1: key, model1: model } = providerProbeConfiguration(live);
  const normalized = providerUrl(api1);
  assert(
    normalized?.startsWith("https://") &&
      normalized === redactSensitiveText(normalized) &&
      isApiKey(key) &&
      isRemoteModel(model),
  );
  const base =
    new URL(normalized).pathname === "/" ? normalized + "/v1" : normalized;
  const vault = new Map<string, string>();
  const credential: Vault = (account) => ({
    getPassword: () => vault.get(account) ?? null,
    setPassword: (value) => {
      vault.set(account, value);
    },
    deletePassword: () => vault.delete(account),
  });
  let catalogs = 0,
    posts = 0,
    catalogResponses = 0,
    postResponses = 0,
    summary: string | undefined,
    setup: unknown;

  function checkPost(body: unknown) {
    assert(
      record(body) &&
        body.model === model &&
        body.stream === (posts === 1) &&
        body.parallel_tool_calls === false &&
        Array.isArray(body.tools) &&
        body.tools.length === 1 &&
        record(body.tools[0]) &&
        record(body.tools[0].function) &&
        body.tools[0].function.name === toolName &&
        Array.isArray(body.messages) &&
        summary,
    );
    if (posts === 0) {
      assert(
        body.messages.length === 1 &&
          record(body.messages[0]) &&
          body.messages[0].role === "user" &&
          typeof body.messages[0].content === "string" &&
          !JSON.stringify(body).includes(marker) &&
          !JSON.stringify(body).includes(question),
      );
      assert.deepEqual(body.tool_choice, {
        type: "function",
        function: { name: toolName },
      });
      setup = body.messages[0];
      return;
    }
    assert.deepEqual(body.stream_options, { include_usage: true });
    assert.equal(body.tool_choice, "none");
    const assistant: unknown = body.messages[1];
    assert(
      record(assistant) &&
        Array.isArray(assistant.tool_calls) &&
        assistant.tool_calls.length === 1,
    );
    const call: unknown = assistant.tool_calls[0];
    assert(record(call) && typeof call.id === "string");
    assert.deepEqual(call, {
      ...syntheticCall,
      id: call.id,
    });
    assert.deepEqual(body.messages, [
      setup,
      { role: "assistant", content: null, tool_calls: [call] },
      { role: "tool", tool_call_id: call.id, content: summary },
      { role: "user", content: question },
    ]);
  }

  const request: typeof fetch = async (url, init) => {
    assert(
      init?.redirect === "error" &&
        new Headers(init.headers).get("Authorization") === `Bearer ${key}`,
    );
    let payload: object;
    if (String(url) === `${base}/models`) {
      assert(!init.method && catalogs === 0 && posts === 0);
      catalogs++;
      payload = { data: [{ id: model }] };
    } else {
      assert(
        String(url) === `${base}/chat/completions` &&
          init.method === "POST" &&
          catalogs === 1 &&
          posts < 2 &&
          typeof init.body === "string" &&
          !init.body.includes(key) &&
          !init.body.includes(projectRoot()),
      );
      const body: unknown = JSON.parse(init.body);
      checkPost(body);
      posts++;
      payload = {
        model,
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
        choices: [
          {
            index: 0,
            finish_reason: posts === 1 ? "tool_calls" : "stop",
            message:
              posts === 1
                ? {
                    role: "assistant",
                    tool_calls: [syntheticCall],
                    reasoning: "IGNORED_PROBE_REASONING",
                  }
                : { role: "assistant", content: marker },
          },
        ],
      };
    }
    if (!live) return Response.json(payload);
    const response = await fetch(url, init);
    if (init.method === "POST") postResponses++;
    else catalogResponses++;
    console.log("provider", 1, init.method ?? "GET", response.status);
    return response;
  };
  return {
    counts: () => ({ catalogs, posts }),
    httpResponses: () => ({ catalogs: catalogResponses, posts: postResponses }),
    create: (history: string) => new Providers(history, credential, request),
    clear: () => vault.clear(),
    confirm(approved: string) {
      assert(
        posts === 0 &&
          !summary &&
          approved.includes(marker) &&
          approved === redactSensitiveText(approved),
      );
      summary = approved;
    },
    async register(client: Pick<Probe, "command">) {
      const result = await client.command({
        type: "provider.manage",
        action: "save",
        name: "api1",
        baseUrl: base,
        key,
      });
      assert(isProviderSettings(result.providers));
      const providers = result.providers.providers;
      assert(providers.length === 1 && providers[0].models.includes(model));
      return remoteRef(providers[0].id, model);
    },
  };
}
