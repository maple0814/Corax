import { nativeKey, record, shortText } from "@corax/protocol";

type Answer = { id?: string; text: string; explicit: boolean };
type Result = { text: string } | { error: "executor_empty" | "invalid_output" };

function same(a: Answer, b: Answer) {
  return a.id === b.id && a.text === b.text && a.explicit === b.explicit;
}

// Only item/completed can supply the answer. A terminal snapshot may
// corroborate it, but must never replace it or revive an earlier message.
export class CandidateAnswer {
  private answer?: Answer;
  private invalid = false;
  private progress = new Set<string>();

  observe({ id, phase, text }: Record<string, unknown>) {
    if (this.invalid) return;
    if (id !== undefined && !nativeKey(id)) {
      this.invalid = true;
      return;
    }
    if (phase === "commentary" || phase === "partial_answer") {
      if (!id || this.answer || this.progress.size >= 128) this.invalid = true;
      else this.progress.add(id);
      return;
    }
    const explicit = phase === "final_answer";
    if (
      (explicit ? !id : phase != null || this.progress.size > 0) ||
      (id && this.progress.has(id)) ||
      !shortText(text, 65536)
    ) {
      this.invalid = true;
      return;
    }
    const next = { id, text, explicit };
    if (this.answer && (!id || !same(this.answer, next))) this.invalid = true;
    else this.answer = next;
  }

  result(items: readonly unknown[] = []): Result {
    if (this.invalid) return { error: "invalid_output" };
    if (!this.answer) return { error: "executor_empty" };
    if (items.length) {
      const snapshot = new CandidateAnswer();
      for (const item of items) {
        if (record(item) && item.type === "agentMessage")
          snapshot.observe(item);
      }
      if (
        snapshot.invalid ||
        !snapshot.answer ||
        !same(this.answer, snapshot.answer)
      )
        return { error: "invalid_output" };
    }
    return { text: this.answer.text };
  }
}
