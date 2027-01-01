import { record, antigravityModel } from "@corax/protocol";

export function isolatedRequest(
  payload: Record<string, unknown>,
  model: string,
) {
  const config = payload.generationConfig;
  const thinking = record(config) && config.thinkingConfig;
  if (
    model !== antigravityModel ||
    !record(thinking) ||
    thinking.thinkingLevel !== "HIGH" ||
    thinking.includeThoughts !== true ||
    !Array.isArray(payload.tools)
  )
    throw Error("invalid_request");
  return JSON.stringify({
    contents: payload.contents,
    systemInstruction: payload.systemInstruction,
    generationConfig: config,
  });
}

// This version executes file calls without requesting ACP approval. Only forward text.
export function isolatedEvent(event: Record<string, unknown>) {
  const candidate =
    Array.isArray(event.candidates) &&
    event.candidates.length === 1 &&
    event.candidates[0];
  if (
    !record(candidate) ||
    !record(candidate.content) ||
    candidate.content.role !== "model" ||
    !Array.isArray(candidate.content.parts)
  )
    throw Error("invalid_response");
  const parts = candidate.content.parts.map((part: unknown) => {
    if (
      !record(part) ||
      typeof part.text !== "string" ||
      Object.keys(part).some(
        (k) => !["text", "thought", "thoughtSignature"].includes(k),
      ) ||
      (part.thought !== undefined && typeof part.thought !== "boolean")
    )
      throw Error("invalid_response");
    return { text: part.text, thought: part.thought };
  });
  return JSON.stringify({
    modelVersion: event.modelVersion,
    candidates: [
      {
        content: { role: "model", parts },
        finishReason: candidate.finishReason,
      },
    ],
  });
}
