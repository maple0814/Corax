import { record, shortText, type ApiResponseReceipt } from "@corax/protocol";
import { StreamRedaction } from "../security/stream-redaction.js";
import { providerJson, type CompletionResult } from "./compatible.js";
import { providerEvents } from "./event-stream.js";
import {
  invalidResponse,
  parseProviderJson,
  responseReceipt,
  type PublishText,
} from "./response-fields.js";
import { withResponseTimeout } from "./response-timeout.js";

export function messagesHeaders(key: string) {
  return { "x-api-key": key, "anthropic-version": "2023-06-01" };
}
type Bound = {
  base: string;
  key: string;
  model: string;
  activeSignal: AbortSignal;
  onDelta?: PublishText;
};
function usage(model: unknown, raw: unknown): ApiResponseReceipt {
  if (raw == null) return responseReceipt({ model });
  if (!record(raw)) return invalidResponse();
  const count = (v: unknown) =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0
      ? v
      : invalidResponse();
  const cached = count(raw.cache_read_input_tokens ?? 0);
  const input =
    count(raw.input_tokens) +
    cached +
    count(raw.cache_creation_input_tokens ?? 0);
  const output = count(raw.output_tokens);
  return responseReceipt({
    model,
    usage: {
      prompt_tokens: input,
      completion_tokens: output,
      total_tokens: input + output,
      ...(raw.cache_read_input_tokens != null
        ? { prompt_tokens_details: { cached_tokens: cached } }
        : {}),
    },
  });
}
function validMessage(value: unknown) {
  if (
    !record(value) ||
    value.type !== "message" ||
    value.role !== "assistant" ||
    !Array.isArray(value.content) ||
    typeof value.model !== "string" ||
    value.error != null
  )
    return invalidResponse();
  return {
    ...value,
    model: value.model,
    content: value.content,
    usage: value.usage,
    stop_reason: value.stop_reason,
  };
}
function success(reason: unknown) {
  return reason === "end_turn" || reason === "stop_sequence";
}
function complete(
  text: string,
  key: string,
  receipt: ApiResponseReceipt,
): CompletionResult {
  if (
    !shortText(text, 65536) ||
    text.includes("\0") ||
    text === key ||
    (key.length >= 6 && text.includes(key))
  )
    return invalidResponse();
  return { text, responses: [receipt] };
}
async function readStream(
  body: ReadableStream<Uint8Array>,
  key: string,
  signal: AbortSignal,
  send: PublishText,
  progress: () => void,
) {
  let model: string | undefined,
    counts: Record<string, unknown> | undefined,
    receipt: ApiResponseReceipt | undefined;
  let index = 0,
    open = false,
    text = "",
    pending = "",
    last = -Infinity;
  const flush = () => {
    if (!pending) return;
    signal.throwIfAborted();
    send(pending, receipt);
    pending = "";
    last = performance.now();
  };
  const filter = new StreamRedaction((delta) => {
    pending += delta;
    if (performance.now() - last >= 50 || pending.length >= 512) flush();
  }, key);
  const append = (value: unknown) => {
    if (
      typeof value !== "string" ||
      value.includes("\0") ||
      text.length + value.length > 65536 ||
      (key.length >= 6 && (text.slice(1 - key.length) + value).includes(key))
    )
      return invalidResponse();
    if (value) {
      progress();
      text += value;
      filter.push(value);
    }
  };
  for await (const data of providerEvents(body, signal)) {
    const event = parseProviderJson(data, key);
    if (!record(event) || event.error != null) return invalidResponse();
    if (event.type === "ping") continue;
    if (!model) {
      if (event.type !== "message_start") return invalidResponse();
      const message = validMessage(event.message);
      if (message.content.length || message.stop_reason != null)
        return invalidResponse();
      model = message.model;
      usage(model, message.usage);
      if (record(message.usage)) counts = message.usage;
      continue;
    }
    if (receipt) {
      if (event.type !== "message_stop") return invalidResponse();
      const result = complete(text, key, receipt);
      filter.finish();
      flush();
      return result;
    }
    if (event.type === "message_delta") {
      if (
        open ||
        !index ||
        !record(event.delta) ||
        !success(event.delta.stop_reason) ||
        (event.usage != null && !record(event.usage))
      )
        return invalidResponse();
      receipt = usage(
        model,
        event.usage == null ? undefined : { ...counts, ...event.usage },
      );
      continue;
    }
    if (event.index !== index) return invalidResponse();
    if (
      !open &&
      event.type === "content_block_start" &&
      record(event.content_block) &&
      event.content_block.type === "text"
    ) {
      open = true;
      append(event.content_block.text);
    } else if (
      open &&
      event.type === "content_block_delta" &&
      record(event.delta) &&
      event.delta.type === "text_delta"
    ) {
      append(event.delta.text);
    } else if (open && event.type === "content_block_stop") {
      open = false;
      index++;
    } else return invalidResponse();
  }
  return invalidResponse();
}
export function messages(
  { base, model, key, activeSignal, onDelta }: Bound,
  prompt: string,
  request: typeof fetch,
) {
  return withResponseTimeout(
    activeSignal,
    !!onDelta,
    async (signal, progress) => {
      const response = await request(`${base}/messages`, {
        method: "POST",
        signal,
        redirect: "error",
        headers: {
          ...messagesHeaders(key),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          messages: [{ role: "user", content: prompt }],
          stream: !!onDelta,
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
      )
        return readStream(response.body, key, signal, onDelta, progress);
      const msg = validMessage(await providerJson(response, key, signal));
      if (!success(msg.stop_reason)) return invalidResponse();
      const text = msg.content
        .map((part: unknown) =>
          record(part) && part.type === "text" && typeof part.text === "string"
            ? part.text
            : invalidResponse(),
        )
        .join("");
      return complete(text, key, usage(msg.model, msg.usage));
    },
  );
}
