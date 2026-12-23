import { stripVTControlCharacters } from "node:util";
import { redactSensitiveText } from "./redaction.js";

export function previewBytes(text: string, bytes: number): string {
  if (Buffer.byteLength(text) <= bytes) return text;
  return Buffer.from(text)
    .subarray(0, bytes)
    .toString("utf8")
    .replace(/\uFFFD$/u, "");
}

// Keep this separate from approval text: an activity preview is never an authorization target.
export function activityText(raw: string): string {
  const text = stripVTControlCharacters(raw).replace(/\p{Cc}/gu, (c) =>
    c === "\n" || c === "\t" ? c : "",
  );
  return redactSensitiveText(text, Number.MAX_SAFE_INTEGER)
    .replace(/(\b[A-Z][A-Z0-9_]*=)(?:"[^"\n]*"|'[^'\n]*'|\S+)/g, "$1[REDACTED]")
    .replace(
      /(--(?:token|api-key|secret|pass(?:wd|word))\s+)[^\r\n]+/gi,
      "$1[REDACTED]",
    )
    .replace(/(^|[\s"'=:(])(?:[a-z]:[\\/]|\\\\|~?\/)[^\s"']*/gi, "$1[PATH]");
}
