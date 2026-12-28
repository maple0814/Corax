import {
  isApiResponseReceipt,
  isRemoteModel,
  record,
  shortText,
  type ApiResponseReceipt,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { Retryable } from "../harness/worker.js";
export class ProviderFailure extends Error {}
async function json(response: Response, key: string): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if ([401, 403].includes(response.status))
      throw new ProviderFailure("provider_auth");
    if (response.status === 429 || response.status >= 500)
      throw new Retryable();
    throw new ProviderFailure("provider_rejected");
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 1024 * 1024) throw new ProviderFailure("provider_response");
      parts.push(chunk.value);
    }
  } finally {
    await reader.cancel();
  }
  try {
    return JSON.parse(
      Buffer.concat(parts).toString("utf8"),
      (_, x: unknown) => {
        if (
          typeof x === "string" &&
          (x === key || (key.length >= 6 && x.includes(key)))
        )
          throw new Error("credential_echo");
        return x;
      },
    );
  } catch {
    throw new ProviderFailure("provider_response");
  }
}
export async function catalog(
  base: string,
  key: string,
  signal: AbortSignal,
  request = fetch,
) {
  const response = await request(`${base}/models`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    redirect: "error",
  });
  const body = await json(response, key);
  if (!record(body) || !Array.isArray(body.data) || body.data.length > 1000)
    throw new ProviderFailure("provider_response");
  const models = new Set<string>();
  for (const row of body.data) {
    if (
      !record(row) ||
      !isRemoteModel(row.id) ||
      redactSensitiveText(row.id) !== row.id
    )
      throw new ProviderFailure("provider_response");
    models.add(row.id);
  }
  if (!models.size) throw new ProviderFailure("provider_empty");
  return [...models].sort();
}
async function completionBody(
  base: string,
  key: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
  request = fetch,
) {
  const body = await chatResponse(
    base,
    key,
    {
      model,
      messages: [{ role: "user", content: prompt }],
      stream: false,
    },
    signal,
    request,
  );
  return body;
}

export type CompletionResult = {
  text: string;
  responses: ApiResponseReceipt[];
};

export async function completion(...args: Parameters<typeof completionBody>) {
  return finalText(singleChoice(await completionBody(...args)));
}

export async function completionResult(
  ...args: Parameters<typeof completionBody>
): Promise<CompletionResult> {
  const body = await completionBody(...args);
  return {
    text: finalText(singleChoice(body)),
    responses: [responseReceipt(body)],
  };
}

export function responseReceipt(body: unknown): ApiResponseReceipt {
  if (!record(body)) throw new ProviderFailure("provider_response");
  const usage = body.usage;
  const receipt = {
    model: body.model ?? null,
    usage:
      usage == null
        ? null
        : record(usage)
          ? {
              input: usage.prompt_tokens,
              output: usage.completion_tokens,
              total: usage.total_tokens,
            }
          : usage,
  };
  if (
    !isApiResponseReceipt(receipt) ||
    (receipt.model !== null &&
      redactSensitiveText(receipt.model) !== receipt.model)
  )
    throw new ProviderFailure("provider_response");
  return receipt;
}

export async function chatResponse(
  base: string,
  key: string,
  payload: {
    model: string;
    messages: readonly object[];
    stream: false;
    tools?: readonly object[];
    tool_choice?: object | "none";
    parallel_tool_calls?: false;
  },
  signal: AbortSignal,
  request: typeof fetch,
) {
  signal.throwIfAborted();
  const response = await request(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    redirect: "error",
    signal,
    body: JSON.stringify(payload),
  });
  return json(response, key);
}

export function singleChoice(body: unknown): unknown {
  return record(body) &&
    Array.isArray(body.choices) &&
    body.choices.length === 1
    ? body.choices[0]
    : undefined;
}

export function finalText(choice: unknown) {
  if (
    !record(choice) ||
    choice.finish_reason !== "stop" ||
    !record(choice.message) ||
    choice.message.tool_calls ||
    choice.message.function_call ||
    !shortText(choice.message.content, 65536)
  )
    throw new ProviderFailure("provider_response");
  return choice.message.content;
}
