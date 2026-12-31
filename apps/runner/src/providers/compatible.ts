import {
  isRemoteModel,
  validWindow,
  type ModelMeter,
  record,
  shortText,
  type ApiResponseReceipt,
  type ReasoningLevel,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { Retryable } from "../harness/worker.js";
import {
  parseProviderJson,
  ProviderFailure,
  responseReceipt,
  type PublishText,
} from "./response-fields.js";
import { withResponseTimeout } from "./response-timeout.js";
import { streamCompletion } from "./stream-completion.js";
export {
  ProviderFailure,
  responseReceipt,
  type PublishText,
} from "./response-fields.js";

export async function providerJson(
  response: Response,
  key: string,
  signal?: AbortSignal,
): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if ([401, 403].includes(response.status))
      throw new ProviderFailure("provider_auth");
    if (response.status === 429 || response.status >= 500)
      throw new Retryable();
    throw new ProviderFailure("provider_rejected");
  }
  const reader = response.body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const chunk = await reader.read();
      signal?.throwIfAborted();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 1024 * 1024) throw new ProviderFailure("provider_response");
      parts.push(chunk.value);
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    await reader.cancel();
  }
  return parseProviderJson(Buffer.concat(parts).toString("utf8"), key);
}
export async function catalog(
  base: string,
  key: string,
  signal: AbortSignal,
  request = fetch,
  modelValidator: (value: unknown) => value is string = isRemoteModel,
  extraHeaders: Record<string, string> = {},
  onMeter?: (model: string, meter: ModelMeter) => void,
  auth: "bearer" | "anthropic" = "bearer",
) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const response = await request(`${base}/models`, {
    headers: {
      ...(auth === "anthropic" ? {} : { Authorization: `Bearer ${key}` }),
      ...extraHeaders,
    },
    signal: deadline,
    redirect: "error",
  });
  const body = await providerJson(response, key, deadline);
  if (!record(body) || !Array.isArray(body.data) || body.data.length > 1000)
    throw new ProviderFailure("provider_response");
  const models = new Set<string>();
  for (const row of body.data) {
    if (
      !record(row) ||
      !modelValidator(row.id) ||
      redactSensitiveText(row.id) !== row.id
    )
      throw new ProviderFailure("provider_response");
    const window =
      row.context_length ??
      row.context_window ??
      row.model_context_window ??
      row.max_input_tokens;
    const includeUsage =
      row.supports_stream_options ?? row.supports_stream_usage;
    const meter: ModelMeter = {};
    if (validWindow(window)) meter.catalogWindow = window;
    if (typeof includeUsage === "boolean") meter.includeUsage = includeUsage;
    if (Object.keys(meter).length) onMeter?.(row.id, meter);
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
  onDelta?: PublishText,
  includeUsage = true,
  reasoningEffort?: ReasoningLevel,
) {
  return chatResponse(
    base,
    key,
    {
      model,
      messages: [{ role: "user", content: prompt }],
    },
    signal,
    request,
    onDelta,
    includeUsage,
    reasoningEffort,
  );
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

export async function chatResponse(
  base: string,
  key: string,
  payload: {
    model: string;
    messages: readonly object[];
    tools?: readonly object[];
    tool_choice?: object | "none";
    parallel_tool_calls?: false;
  },
  parent: AbortSignal,
  request: typeof fetch,
  onDelta?: PublishText,
  includeUsage = true,
  reasoningEffort?: ReasoningLevel,
) {
  return withResponseTimeout(parent, !!onDelta, async (signal, progress) => {
    const response = await request(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      redirect: "error",
      signal,
      body: JSON.stringify({
        ...payload,
        ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
        stream: !!onDelta,
        ...(onDelta && includeUsage
          ? { stream_options: { include_usage: true } }
          : {}),
      }),
    });
    if (
      onDelta &&
      response.ok &&
      response.body &&
      response.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase() === "text/event-stream"
    ) {
      return streamCompletion(
        response.body,
        key,
        signal,
        onDelta,
        payload.tool_choice === "none" ? payload.model : undefined,
        progress,
      );
    }
    return providerJson(response, key, signal);
  });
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
