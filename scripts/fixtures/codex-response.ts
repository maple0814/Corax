import { randomUUID } from "node:crypto";
export function codexResponse(
  model: string,
  reply: string,
  tool: boolean | { name: string; args: Record<string, string> } = false,
) {
  const response = {
    id: "resp_" + randomUUID(),
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    output: [],
    model,
    status: "in_progress",
  };
  const item = tool
    ? {
        type: "function_call",
        id: "fc_test",
        call_id: "call_test",
        name: typeof tool === "object" ? tool.name : "exec_command",
        arguments: JSON.stringify(
          typeof tool === "object"
            ? tool.args
            : {
                cmd: "Set-Content -Path ./marker.txt -Value ok",
                login: false,
              },
        ),
      }
    : {
        type: "message",
        id: "msg_" + randomUUID(),
        role: "assistant",
        status: "in_progress",
        content: [],
      };
  const content = [{ type: "output_text", text: reply, annotations: [] }];
  const output = [
    { ...item, ...(tool ? {} : { content }), status: "completed" },
  ];
  const events = [
    { type: "response.created", response },
    { type: "response.output_item.added", output_index: 0, item },
    ...(tool
      ? []
      : [
          {
            type: "response.output_text.delta",
            item_id: item.id,
            output_index: 0,
            content_index: 0,
            delta: reply,
          },
        ]),
    { type: "response.output_item.done", output_index: 0, item: output[0] },
    {
      type: "response.completed",
      response: {
        ...response,
        status: "completed",
        output,
        usage: {
          input_tokens: 5,
          output_tokens: 3,
          total_tokens: 8,
          input_tokens_details: {
            cached_tokens: 0,
            text_tokens: 5,
            image_tokens: 0,
            audio_tokens: 0,
          },
          output_tokens_details: { reasoning_tokens: 0, text_tokens: 3 },
          num_sources_used: 0,
          cost_in_usd_ticks: 0,
        },
      },
    },
  ];

  return events
    .map(
      (e, sequence_number) =>
        "event: " +
        e.type +
        "\ndata: " +
        JSON.stringify({ ...e, sequence_number }) +
        "\n\n",
    )
    .join("");
}
