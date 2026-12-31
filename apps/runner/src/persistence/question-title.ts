import { normalizeSessionTitle } from "@corax/protocol";
import {
  internalPrompt,
  standaloneRequest,
} from "../security/history-visibility.js";
import { redactSensitiveText } from "../security/redaction.js";

const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export function questionTitle(raw: unknown): string | undefined {
  if (typeof raw !== "string") return;
  const request = standaloneRequest(raw) ?? raw;
  if (internalPrompt(request)) return;
  const text = normalizeSessionTitle(
    redactSensitiveText(request).replace(
      /^\s*\/(?:plan|corax\s+orchestrate)\s+/i,
      "",
    ),
  );
  if (!text || text === "/compact") return;
  const first = text.split(/(?<=[。！？]|[!?](?=\s)|\.(?=\s))/u, 1)[0];
  const parts = Array.from(segments.segment(first), (s) => s.segment);
  return parts.length > 32
    ? parts.slice(0, 31).join("").trimEnd() + "…"
    : first;
}
