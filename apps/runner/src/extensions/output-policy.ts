import { record, type ManagedSettings } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";

type Policy = ManagedSettings["mcpOutput"];
const outputLimit = 32768;
function invalid(): never {
  throw Error("mcp_output_invalid");
}
export function safeToolText(text: string, policy: Policy = "reject") {
  if (text.includes("\0") || Buffer.byteLength(text) > outputLimit) invalid();
  const safe = redactSensitiveText(text, outputLimit).replace(
    /(["'](?:authorization|proxy-authorization|cookie|set-cookie)["']\s*:\s*)(?:"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)|[^\s,}]+)/gi,
    '$1"[REDACTED]"',
  );
  if (Buffer.byteLength(safe) > outputLimit) invalid();
  if (safe !== text && policy === "reject") invalid();
  return safe;
}
// Tool continuations stay under their original tool/call IDs. Never promote output to a user message.
export function protectToolOutputs(
  payload: Record<string, unknown>,
  protocol: "messages" | "responses" | "gemini",
  policy: Policy = "reject",
) {
  const input =
    protocol === "messages"
      ? payload.messages
      : protocol === "responses"
        ? payload.input
        : payload.contents;
  if (!Array.isArray(input)) invalid();
  let remaining = 131072;
  let changed = false;
  function inspect(value: unknown, depth = 0): unknown {
    if (depth > 12) invalid();
    if (typeof value === "string") return safeToolText(value, policy);
    if (Array.isArray(value))
      return value.map((item) => inspect(item, depth + 1));
    if (!record(value)) return value;
    if (
      [
        "image",
        "input_image",
        "input_audio",
        "file",
        "resource_link",
        "input_file",
        "audio",
        "resource",
        "document",
      ].includes(String(value.type)) ||
      "inlineData" in value ||
      "inline_data" in value ||
      "file_data" in value ||
      "blob" in value ||
      "fileData" in value
    )
      invalid();
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => {
        safeToolText(key, "reject");
        if (
          /^(authorization|proxy-authorization|cookie|set-cookie|api[_-]?key|token|access[_-]?token|refresh[_-]?token|password|secret|client[_-]?secret)$/i.test(
            key,
          )
        ) {
          if (policy === "reject") invalid();
          return [key, "[REDACTED]"];
        }
        return [key, inspect(entry, depth + 1)];
      }),
    );
  }
  function protect(item: Record<string, unknown>, field: string) {
    const value = item[field];
    if (typeof value !== "string" && !Array.isArray(value) && !record(value))
      invalid();
    const before = JSON.stringify(value);
    if (Buffer.byteLength(before) > outputLimit) invalid();
    const filtered = inspect(value);
    const after = JSON.stringify(filtered);
    const size = Math.max(Buffer.byteLength(before), Buffer.byteLength(after));
    remaining -= size;
    if (remaining < 0 || size > outputLimit) invalid();
    if (before !== after) {
      item[field] = filtered;
      changed = true;
    }
  }
  for (const entry of input) {
    if (!record(entry)) continue;
    if (
      protocol === "responses" &&
      [
        "function_call_output",
        "custom_tool_call_output",
        "mcp_call",
        "mcp_call_output",
      ].includes(String(entry.type))
    ) {
      if (entry.type !== "mcp_call" || entry.output != null)
        protect(entry, "output");
      if (entry.error != null) protect(entry, "error");
    }
    if (protocol === "messages" && Array.isArray(entry.content))
      for (const part of entry.content) {
        if (
          record(part) &&
          (part.type === "tool_result" || part.type === "mcp_tool_result")
        )
          protect(part, "content");
      }
    if (protocol === "gemini" && Array.isArray(entry.parts))
      for (const part of entry.parts) {
        if (!record(part)) continue;
        const key =
          "functionResponse" in part ? "functionResponse" : "function_response";
        if (!(key in part)) continue;
        const response = part[key];
        if (!record(response) || !record(response.response)) invalid();
        protect(response, "response");
        if (response.parts !== undefined) protect(response, "parts");
      }
  }
  return changed;
}
