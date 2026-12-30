import { record, shortText, type ApiResponseReceipt } from "@corax/protocol";
import { StreamRedaction } from "../security/stream-redaction.js";
import { providerEvents } from "./event-stream.js";
import {
  invalidResponse,
  parseProviderJson,
  responseReceipt,
  type PublishText,
} from "./response-fields.js";

function readChoice(choice: unknown) {
  if (
    !record(choice) ||
    (choice.index !== undefined && choice.index !== 0) ||
    (choice.finish_reason != null && choice.finish_reason !== "stop") ||
    !record(choice.delta)
  )
    return invalidResponse();
  const delta = choice.delta;
  if (
    (delta.role != null && delta.role !== "assistant") ||
    delta.tool_calls != null ||
    delta.function_call != null ||
    delta.refusal != null ||
    (delta.content != null && typeof delta.content !== "string")
  )
    return invalidResponse();
  return {
    content: delta.content ?? "",
    stopped: choice.finish_reason === "stop",
    role: delta.role,
  };
}

class ChatStream {
  private model: string | null = null;
  private usage: unknown;
  private window?: number;
  sample?: ApiResponseReceipt;
  private stopped = false;
  private hasRole = false;
  private text = "";
  private readonly filter: StreamRedaction;

  constructor(
    private readonly key: string,
    publish: (text: string) => void,
    private readonly expectedModel?: string,
    private readonly progress?: () => void,
  ) {
    this.filter = new StreamRedaction(publish, key);
  }

  accept(data: string) {
    const frame = parseProviderJson(data, this.key);
    if (!record(frame) || frame.error != null || !Array.isArray(frame.choices))
      return invalidResponse();
    const receipt = responseReceipt(frame);
    if (receipt.model) {
      if (this.model && receipt.model !== this.model) return invalidResponse();
      this.model = receipt.model;
    }
    if (this.expectedModel && this.model !== this.expectedModel)
      return invalidResponse();
    if (receipt.usage) {
      this.usage = frame.usage;
      this.window = receipt.usage.window ?? this.window;
      this.sample = { model: this.model, usage: receipt.usage };
    }
    if (!frame.choices.length) return; // usage-only or prompt filter metadata
    if (this.stopped || frame.choices.length !== 1) return invalidResponse();
    const { content, stopped, role } = readChoice(frame.choices[0]);
    this.stopped = stopped;
    this.hasRole ||= role === "assistant";
    if (!content) return;
    if (this.expectedModel && !this.hasRole) return invalidResponse();
    // A credential echo can span multiple JSON strings.
    const overlap =
      this.key.length >= 6 ? this.text.slice(1 - this.key.length) : "";
    if (
      this.text.length + content.length > 65536 ||
      content.includes("\0") ||
      (this.key.length >= 6 && (overlap + content).includes(this.key))
    )
      return invalidResponse();
    this.progress?.();
    this.text += content;
    this.filter.push(content);
  }

  finish() {
    if (!this.stopped || !shortText(this.text, 65536) || this.text === this.key)
      return invalidResponse();
    this.filter.finish();
    return {
      model: this.model,
      usage: this.usage,
      model_context_window: this.window,
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: this.text },
        },
      ],
    };
  }
}

export async function streamCompletion(
  body: ReadableStream<Uint8Array>,
  key: string,
  signal: AbortSignal,
  onDelta: PublishText,
  expectedModel?: string,
  progress?: () => void,
) {
  // Flush the first safe prefix immediately. Coalesce bursts so a fast
  // provider doesn't incur one vault read and SQLite commit per token.
  let pending = "";
  let last = -Infinity;
  const flush = () => {
    if (!pending) return;
    signal.throwIfAborted();
    onDelta(pending, stream.sample);
    stream.sample = undefined;
    pending = "";
    last = performance.now();
  };
  const stream = new ChatStream(
    key,
    (text) => {
      pending += text;
      if (performance.now() - last >= 50 || pending.length >= 512) flush();
    },
    expectedModel,
    progress,
  );
  for await (const data of providerEvents(body, signal)) stream.accept(data);
  signal.throwIfAborted();
  const result = stream.finish();
  flush();
  return result;
}
