import { contextOrder } from "@corax/protocol";
import type { ContextReferences } from "../context/turn-input.js";
import { prefix } from "../security/history-visibility.js";

// Codex 0.177.4 experimental TurnStartParams / AdditionalContextEntry.
export type AdditionalContext = Record<
  string,
  { value: string; kind: "untrusted"; name: string }
>;
const maxEntryBytes = 4000;

export function supportsAdditionalContext(version: string | undefined) {
  return process.platform === "darwin" && version === "0.177.4";
}

export function additionalContext(
  references: ContextReferences,
): AdditionalContext {
  const entries: AdditionalContext = {};
  for (const source of contextOrder) {
    if (source === "request") continue;
    const text = references[source];
    if (!text) continue;
    let part = "";
    let bytes = 0;
    let index = 0;
    const append = () => {
      entries[`corax.${source}.${String(index++).padStart(4, "0")}`] = {
        value: part,
        kind: "untrusted",
        name: `corax_${source}`,
      };
    };
    for (const point of text) {
      const size = Buffer.byteLength(point);
      if (bytes + size > maxEntryBytes) {
        append();
        part = "";
        bytes = 0;
      }
      part += point;
      bytes += size;
    }
    if (part) append();
  }
  if (Object.keys(entries).length) {
    entries["corax.reference"] = {
      value: prefix.trimEnd(),
      kind: "untrusted",
      name: "corax_reference_boundary",
    };
  }
  return entries;
}
