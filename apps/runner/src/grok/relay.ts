import { grokModel, record, isProviderId } from "@corax/protocol";
import { providerJson, ProviderFailure } from "../providers/compatible.js";

export async function grokAccount(
  base: string,
  key: string,
  request: typeof fetch,
  signal: AbortSignal,
) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
  const response = await request(base + "/api-key", {
    headers: { Authorization: "Bearer " + key },
    redirect: "error",
    signal: timeout,
  });
  const data = await providerJson(response, key, timeout);
  if (
    !record(data) ||
    !isProviderId(data.api_key_id) ||
    !isProviderId(data.user_id) ||
    !isProviderId(data.team_id) ||
    data.api_key_blocked !== false ||
    data.api_key_disabled !== false ||
    data.user_blocked !== false ||
    data.team_blocked !== false ||
    !Array.isArray(data.acls) ||
    data.acls.length > 256 ||
    !data.acls.every(
      (item) =>
        typeof item === "string" && /^[a-zA-Z0-9*:._/-]{1,128}$/.test(item),
    )
  )
    throw new ProviderFailure("provider_auth");
  return {
    name: "Corax",
    api_key_id: data.api_key_id,
    user_id: data.user_id,
    team_id: data.team_id,
    acls: data.acls,
    api_key_blocked: false,
    api_key_disabled: false,
    user_blocked: false,
    team_blocked: false,
  };
}

// Grok also requests titles and summaries. Those requests lack the main tool set.
export function grokRequest(payload: Record<string, unknown>) {
  if (payload.model !== grokModel || !Array.isArray(payload.tools))
    throw Error("invalid_request");
  const allowed = payload.tools.filter(
    (item) => record(item) && item.type === "function" && item.name === "write",
  );
  if (allowed.length !== 1) throw Error("invalid_request");
  return JSON.stringify({ ...payload, tools: allowed, store: false });
}
export function validateGrokEvent(event: Record<string, unknown>) {
  if (
    typeof event.type !== "string" ||
    !/^response\.(?:created|in_progress|completed|output_item\.(?:added|done)|content_part\.(?:added|done)|output_text\.(?:delta|done)|function_call_arguments\.(?:delta|done)|reasoning(?:_summary)?_(?:text|part)\.(?:added|delta|done))$/.test(
      event.type,
    )
  )
    throw Error("invalid_response");
  const items: unknown[] = [];
  if (
    event.type.startsWith("response.output_item.") ||
    event.item !== undefined
  )
    items.push(event.item);
  if (record(event.response) && event.response.output !== undefined) {
    if (!Array.isArray(event.response.output)) throw Error("invalid_response");
    items.push(...event.response.output);
  }
  for (const item of items) {
    if (
      !record(item) ||
      (item.type !== "message" &&
        item.type !== "reasoning" &&
        !(item.type === "function_call" && item.name === "write"))
    )
      throw Error("invalid_response");
  }
}
