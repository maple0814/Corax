import {
  inputWindow,
  type ApiResponseReceipt,
  type ProviderSettings,
  type ModelMeter,
} from "@corax/protocol";
import type { Instance } from "../workbench/agent-projection.js";

// Only exact public model identifiers have a built-in context limit. A
// gateway alias or an output limit is not evidence for a context window.
const specs = new Map<string, number>([
  ["gpt-4o", 128000],
  ["gpt-4o-mini", 128000],
  ["gpt-4-turbo", 128000],
  ["gpt-4", 8192],
  ["gpt-4.1", 1047576],
  ["gpt-4.1-mini", 1047576],
  ["gpt-4.1-nano", 1047576],
  ["o3", 200000],
  ["o4-mini", 200000],
  ["o1", 200000],
  ["o3-mini", 200000],
  ["gpt-5", 400000],
  ["gpt-5-mini", 400000],
  ["gpt-5-nano", 400000],
  ["gpt-5-codex", 400000],
]);
export function modelWindow(
  model?: string,
  meter?: ModelMeter,
  runtime?: number | null,
) {
  if (runtime) return { window: runtime, source: "meterRuntime" } as const;
  if (meter?.catalogWindow)
    return { window: meter.catalogWindow, source: "meterCatalog" } as const;
  const known = model && specs.get(model);
  if (known) return { window: known, source: "meterSpec" } as const;
  if (meter?.manualWindow)
    return { window: meter.manualWindow, source: "meterManual" } as const;
}
export function instanceContext(
  row: Instance,
  providers?: ProviderSettings,
  provisional?: ApiResponseReceipt,
) {
  if (row.compacted) return;
  const receipt =
    row.apiReceipt?.responses.at(-1) ??
    provisional ??
    row.handoffTool?.firstResponse;
  const usage = row.api ? receipt?.usage : row.usage;
  if (!usage) return;
  const config =
    row.connectionId && row.model
      ? providers?.providers.find((p) => p.id === row.connectionId)?.meters?.[
          row.model
        ]
      : undefined;
  const limit = modelWindow(receipt?.model ?? row.model, config, usage.window);
  const reading = inputWindow({
    input: usage.input,
    total: usage.total,
    window: limit?.window ?? null,
  });
  return { input: usage.input, limit, reading };
}
export function instanceTotal(row: Instance, provisional?: ApiResponseReceipt) {
  if (!row.api) return row.lastTotal;
  const receipts = row.apiReceipt?.responses ?? [
    row.handoffTool?.firstResponse,
    provisional,
  ];
  const values = receipts.flatMap((r) => (r?.usage ? [r.usage.total] : []));
  const sum = values.reduce((a, b) => a + b, 0);
  return values.length && Number.isSafeInteger(sum) ? sum : undefined;
}
