import { grokAccount } from "../grok/relay.js";
import {
  probeAgents,
  grokModel,
  antigravityModel,
  record,
  type CheckState,
  type CliAgent,
  type ProviderInfo,
  type ModelCheck,
  type RoutingCommand,
} from "@corax/protocol";
import { messagesHeaders } from "./anthropic.js";
import { providerEvents } from "./event-stream.js";
import { parseProviderJson, ProviderFailure } from "./response-fields.js";
import type { ProviderStore } from "./store.js";

function requestFor(agent: CliAgent, base: string, key: string, model: string) {
  const prompt = "Reply OK";
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "text/event-stream",
  };
  if (agent === "claude-code")
    return {
      endpoint: base + "/messages",
      headers: { ...headers, ...messagesHeaders(key) },
      body: {
        model,
        stream: true,
        max_tokens: 8,
        messages: [{ role: "user", content: prompt }],
      },
    };
  if (agent === "gemini")
    return {
      endpoint:
        base.replace(/\/v1beta(?:\/openai)?$/, "") +
        "/v1beta/models/" +
        encodeURIComponent(model) +
        ":streamGenerateContent?alt=sse",
      headers: { ...headers, "x-goog-api-key": key },
      body: {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 16 },
      },
    };
  return {
    endpoint: base + "/responses",
    headers: { ...headers, Authorization: "Bearer " + key },
    body: {
      model,
      stream: true,
      input: prompt,
      store: false,
      max_output_tokens: 32,
    },
  };
}
async function verifyStream(
  response: Response,
  agent: CliAgent,
  model: string,
  key: string,
  signal: AbortSignal,
): Promise<CheckState> {
  if (
    !response.ok ||
    !response.body ||
    !response.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("text/event-stream")
  ) {
    await response.body?.cancel();
    if ([401, 403].includes(response.status)) return "auth";
    if (response.status === 429) return "limited";
    if ([404, 405, 410, 422].includes(response.status)) return "incompatible";
    return response.status >= 500 ? "network" : "invalid";
  }
  let started = false,
    finished = false,
    bytes = 0,
    events = 0;
  for await (const data of providerEvents(response.body, signal)) {
    bytes += Buffer.byteLength(data);
    if (bytes > 1048576 || ++events > 256) return "invalid";
    const event = parseProviderJson(data, key);
    if (!record(event) || event.error) return "invalid";
    if (agent === "codex" || agent === "grok-build") {
      if (
        record(event.response) &&
        event.response.model !== undefined &&
        event.response.model !== model
      )
        return "invalid";
      if (event.type === "response.created" && record(event.response))
        started = true;
      if (
        event.type === "response.completed" &&
        started &&
        record(event.response) &&
        event.response.status === "completed" &&
        event.response.model === model
      )
        return "passed";
    } else if (agent === "claude-code") {
      if (event.type === "message_start")
        started = record(event.message) && event.message.model === model;
      if (event.type === "message_delta" && record(event.delta))
        finished =
          event.delta.stop_reason === "end_turn" ||
          event.delta.stop_reason === "max_tokens";
      if (event.type === "message_stop" && started && finished) return "passed";
    } else {
      const candidate = Array.isArray(event.candidates)
        ? event.candidates[0]
        : undefined;
      if (event.modelVersion !== model || !record(candidate)) return "invalid";
      if (
        candidate.finishReason === "STOP" ||
        candidate.finishReason === "MAX_TOKENS"
      )
        return "passed";
    }
  }
  return "invalid";
}
async function testProtocol(
  agent: CliAgent,
  provider: ProviderInfo,
  model: string,
  key: string,
  request: typeof fetch,
  cancel: AbortSignal,
): Promise<CheckState> {
  if (agent === "grok-build" && model !== grokModel) return "incompatible";
  const timeout = AbortSignal.timeout(12000);
  const signal = AbortSignal.any([cancel, timeout]);
  const { endpoint, headers, body } = requestFor(
    agent,
    provider.baseUrl,
    key,
    model,
  );
  try {
    signal.throwIfAborted();
    if (agent === "grok-build")
      await grokAccount(provider.baseUrl, key, request, signal);
    const response = await request(endpoint, {
      signal,
      redirect: "error",
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    return await verifyStream(response, agent, model, key, signal);
  } catch (error) {
    if (cancel.aborted) return "cancelled";
    if (timeout.aborted) return "timeout";
    if (error instanceof ProviderFailure && error.message === "provider_auth")
      return "auth";
    return error instanceof ProviderFailure ? "invalid" : "network";
  }
}
export class ModelChecks {
  private active?: { cmd: RoutingCommand; controller: AbortController };
  cancel(cmd: RoutingCommand) {
    const current = this.active?.cmd;
    if (
      !current ||
      current.id !== cmd.id ||
      current.model !== cmd.model ||
      current.revision !== cmd.revision ||
      current.requestId !== cmd.requestId
    )
      return false;
    this.active?.controller.abort();
    return true;
  }
  async run(
    store: ProviderStore,
    provider: ProviderInfo | undefined,
    cmd: RoutingCommand,
    request: typeof fetch,
    shutdown: AbortSignal,
  ) {
    if (!provider?.routing || provider.routing.revision !== cmd.revision)
      throw new ProviderFailure("provider_discovery_expired");
    const { model, requestId } = cmd;
    const existing = provider.routing.checks.find(
      (item) => item.model === model,
    );
    if (cmd.action === "remove-model") {
      if (!existing) throw new ProviderFailure("model_not_available");
      store.updateCheck(provider, cmd);
      return;
    }
    if (!provider.models.includes(model))
      throw new ProviderFailure("model_not_available");
    const key = store.key(provider);
    const check: ModelCheck = {
      model,
      requestId,
      status: "unknown",
      agents: [],
    };
    if (!store.updateCheck(provider, cmd, check)) return;
    const controller = new AbortController();
    this.active = { cmd, controller };
    const signal = AbortSignal.any([controller.signal, shutdown]);
    try {
      let reason: CheckState = "incompatible";
      for (const agent of probeAgents(provider.transport)) {
        if (signal.aborted) break;
        const status = await testProtocol(
          agent,
          provider,
          model,
          key,
          request,
          signal,
        );
        if (status === "passed") {
          check.agents.push(agent);
          if (agent === "gemini" && model === antigravityModel)
            check.agents.push("antigravity");
        } else if (status !== "incompatible") reason = status;
        if (status === "limited" || status === "timeout") break;
      }
      if (signal.aborted) check.agents = [];
      check.status = signal.aborted
        ? "cancelled"
        : check.agents.length
          ? "passed"
          : reason;
      if (!shutdown.aborted) store.updateCheck(provider, cmd, check, true);
    } finally {
      this.active = undefined;
    }
  }
}
