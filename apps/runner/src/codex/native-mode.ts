import type { ModelSelection } from "@corax/protocol";
import { isNativeModel } from "./models.js";
import { NativeFailure } from "./native-history.js";
import type { ThreadOwnership } from "./thread-ownership.js";
import { isRecord } from "./rpc.js";

export function hasNativeModes(data: unknown): boolean {
  if (!Array.isArray(data) || data.length !== 2) return false;
  const seen = new Set<string>();
  for (const entry of data as unknown[]) {
    if (!isRecord(entry) || (entry.mode !== "default" && entry.mode !== "plan"))
      return false;
    seen.add(entry.mode);
  }
  return seen.size === 2;
}

// Codex retains collaboration mode across turns. Arm the reset before writing
// to stdio: a missing reply does not prove the server ignored the switch.
export class NativeModes {
  private readonly reset = new Map<string, symbol>();
  afterPlan(thread: string) {
    this.reset.set(thread, Symbol());
  }
  prepare(
    ownership: ThreadOwnership,
    supported: boolean,
    thread: string,
    selection?: ModelSelection,
    mode?: "plan",
  ) {
    const pending = this.reset.get(thread);
    if (!mode && !pending) return;
    const current = ownership.threadModel(thread);
    const model = selection?.id ?? current;
    if (!supported || !current || !isNativeModel(model))
      throw new NativeFailure("capability_unavailable");
    ownership.assertMain(thread);
    if (mode) this.afterPlan(thread);
    return {
      collaborationMode: {
        mode: mode ?? "default",
        settings: {
          model,
          reasoning_effort:
            selection?.effort ??
            (model === current ? ownership.threadEffort(thread) : undefined) ??
            null,
          developer_instructions: null,
        },
      },
      accepted: () => {
        if (!mode && pending === this.reset.get(thread))
          this.reset.delete(thread);
      },
    };
  }
}
