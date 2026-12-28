import { testName, type ActivityItem, type TestReceipt } from "@corax/protocol";

type CommandActivity = Extract<ActivityItem, { kind: "command" }>;
const maxTests = 32;

// One turn owns these references, including across SQLite replay pages.
export class NativeTestEvidence {
  readonly receipts: TestReceipt[] = [];
  private readonly pending = new Map<string, string>();
  private uncertain = false;

  get incomplete() {
    return this.uncertain || this.pending.size > 0;
  }

  observe(itemId: string | undefined, seq: number, activity: CommandActivity) {
    const { command, status, exitCode, truncated } = activity;
    const started = itemId ? this.pending.get(itemId) : undefined;
    const path = /^node --test ([\w.-]+)$/.exec(command)?.[1];
    if (status === "declined") {
      if (itemId && started && started === path) this.pending.delete(itemId);
      return;
    }
    if (truncated) {
      // A preview may end after a valid-looking file name. Never use it as a receipt.
      if (/^node --test(?:\s|$)/.test(command)) this.uncertain = true;
      return;
    }
    if (!testName(path)) return;
    if (status === "running") {
      if (!itemId || started || this.pending.size >= maxTests)
        this.uncertain = true;
      else this.pending.set(itemId, path);
      return;
    }
    if (itemId) this.pending.delete(itemId);
    if (
      (started !== undefined && started !== path) ||
      exitCode === null ||
      exitCode < 0 ||
      (status === "completed") !== (exitCode === 0) ||
      this.receipts.length >= maxTests
    ) {
      this.uncertain = true;
      return;
    }
    this.receipts.push({ seq, path, exitCode });
  }
}
