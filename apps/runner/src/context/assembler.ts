import { referencePrompt, type ContextReferences } from "./turn-input.js";
import {
  MAX_COMMAND_TEXT_BYTES,
  contextBudget,
  builtinReviewSource,
  contextOrder,
  contextSources,
  isContextMemoryScopes,
  memoryScopes,
  type ContextAudit,
  type ContextFragment,
  type ContextSource,
  type MemoryScope,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import type { RecentHistory } from "../persistence/store-port.js";
import {
  fitReference,
  fitHistory,
  fitMemory,
  type MemoryEntry,
} from "./reference-budget.js";

export type SourceText = {
  text: string;
  state?: "missing" | "unavailable";
  truncated?: boolean;
};
export type ContextInput = Record<
  Exclude<ContextSource, "history" | "memory" | "skill" | "materials">,
  SourceText
> & {
  planning?: boolean;
  materials?: SourceText;
  skill?: SourceText & { provenance?: typeof builtinReviewSource.provenance };
  memory?:
    { records: readonly MemoryEntry[] } | { text: ""; state: "unavailable" };
  history:
    | { text: ""; state: "unavailable" }
    | RecentHistory
    | { summary: string; throughSeq: number; truncated: boolean };
};
export type AssembledContext = {
  images?: string[];
  prompt: string;
  request: string;
  nativeInput?: { text: string; references: ContextReferences };
  audit: ContextAudit;
  memoryScopes?: MemoryScope[];
};
// The request gets the first allocation. JSON quoting and wrappers count against the same budget.
export function assembleContext(input: ContextInput): AssembledContext {
  const fragments: ContextFragment[] = [];
  const reference: ContextReferences = {};
  // A confirmed transfer has already been redacted and fitted. Reserve its
  // encoded bytes before allocating space to optional reference materials.
  if ("summary" in input.history && input.history.summary) {
    if (Buffer.byteLength(JSON.stringify(input.history.summary)) - 2 > 8000)
      throw new Error("context_history_invalid");
    reference.history = input.history.summary;
  }
  let request = "";
  const render = () => referencePrompt(request, reference);
  for (const source of contextOrder) {
    const raw = input[source];
    if (!raw) continue;
    const original = "text" in raw ? raw.text : "";
    let content = redactSensitiveText(original, Number.MAX_SAFE_INTEGER);
    let redacted = content !== original;
    let truncated = "truncated" in raw && Boolean(raw.truncated);
    const present =
      "rounds" in raw
        ? raw.rounds.length > 0
        : "records" in raw
          ? raw.records.length > 0
          : Boolean(original);
    if ("summary" in raw) {
      content = raw.summary;
    } else if (source === "request") {
      request = content;
      if (
        !request.trim() ||
        Buffer.byteLength(request) > MAX_COMMAND_TEXT_BYTES
      )
        throw new Error("context_request_invalid");
    } else if (present) {
      const max = source === "workspace" ? 512 : 12 * 1024;
      reference[source] = "";
      const available =
        contextBudget -
        (input.planning ? 4096 : 0) -
        Buffer.byteLength(render());
      if ("rounds" in raw) {
        ({ content, redacted, truncated } = fitHistory(raw, max, available));
      } else if ("records" in raw) {
        ({ content, redacted, truncated } = fitMemory(
          raw.records,
          max,
          available,
        ));
      } else {
        const clipped = fitReference(content, max, available);
        truncated ||= clipped !== content;
        content = clipped;
      }
      if (content) reference[source] = content;
      else delete reference[source];
    }
    fragments.push({
      source,
      ...(source === "skill" &&
      input.skill?.provenance === builtinReviewSource.provenance
        ? builtinReviewSource
        : contextSources[source]),
      state:
        ("state" in raw && raw.state) ||
        (content ? "included" : present ? "omitted" : "empty"),
      bytes: Buffer.byteLength(content),
      truncated,
      redacted,
      persistBody: false,
    });
  }
  const prompt = render();
  const bytes = Buffer.byteLength(prompt);
  const audit: ContextAudit = {
    version: 1,
    bytes,
    tokenEstimate: Math.ceil(bytes / 4),
    historyThroughSeq:
      "throughSeq" in input.history ? input.history.throughSeq : 0,
    fragments,
  };
  const records =
    input.memory && "records" in input.memory
      ? input.memory.records
      : undefined;
  const scopes =
    records &&
    memoryScopes.filter((scope) => records.some((x) => x.scope === scope));
  return {
    prompt,
    request,
    nativeInput: { text: request, references: reference },
    audit,
    ...(isContextMemoryScopes(scopes, audit) ? { memoryScopes: scopes } : {}),
  };
}
