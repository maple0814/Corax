import { randomUUID } from "node:crypto";
import { record, shortText } from "@corax/protocol";
import { completionResult } from "../../apps/runner/src/providers/compatible.js";
import type { ClaudeRoute } from "./claude-f2-route.js";
export function chatBridge(
  route: ClaudeRoute,
  live: boolean,
  signal: AbortSignal,
): typeof fetch {
  const model = route.model;
  return async (_url, init) => {
    const payload: unknown = JSON.parse(String(init?.body));
    if (
      !record(payload) ||
      payload.model !== model ||
      !Array.isArray(payload.messages) ||
      payload.messages.length !== 1 ||
      !record(payload.messages[0]) ||
      !shortText(payload.messages[0].content, 4096)
    )
      throw Error("invalid_message");
    const reply = live
      ? await completionResult(
          route.endpoint.slice(0, -"/messages".length),
          route.key,
          model,
          payload.messages[0].content,
          init?.signal ?? signal,
        )
      : undefined;
    const receipt = reply?.responses[0];
    if (live && (!receipt || receipt.model !== model || !receipt.usage))
      throw Error("invalid_receipt");
    if (live && !reply) throw Error("missing_response");
    const answer = reply ? reply.text : "if (seen(id)) return 'duplicate';";
    const usage = {
      input_tokens: receipt?.usage?.input ?? 50,
      output_tokens: receipt?.usage?.output ?? 12,
    };
    if (live) console.log("chat response: exact model", usage);
    const message = {
      type: "message",
      id: `msg_${randomUUID()}`,
      role: "assistant",
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage,
    };
    if (!payload.stream)
      return Response.json({
        ...message,
        content: [{ type: "text", text: answer }],
        stop_reason: "end_turn",
      });
    const events = [
      { type: "message_start", message },
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: answer },
      },
      { type: "content_block_stop", index: 0 },
      {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage,
      },
      { type: "message_stop" },
    ];
    return new Response(
      events
        .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
        .join(""),
    );
  };
}
