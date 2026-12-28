import type { CoraxCommandResultEnvelope, CoraxEvent } from "@corax/protocol";

type Page = (
  sessionId: string,
  lastSeq: number,
) => Promise<CoraxCommandResultEnvelope>;
type Deliver = (
  event: CoraxEvent,
  historical: boolean,
  direct: boolean,
) => void;
const limit = 2048;
function incomplete(): never {
  throw new Error("event_replay_incomplete");
}

// A stream belongs to one selection on one connection. Only persisted pages
// may bridge a gap; live frames cannot advance the cursor past missing data.
export class SessionStream {
  private readonly pending = new Map<number, CoraxEvent>();
  private readonly recent = new Map<number, string>();
  private readonly ids = new Map<string, number>();
  private reading = false;
  private disposed = false;

  constructor(
    readonly sessionId: string,
    readonly threadId: string,
    private cursor: number,
    private readonly read: Page,
    private readonly deliver: Deliver,
    private readonly failure: () => void,
    private readonly replayChanged?: (reading: boolean) => void,
  ) {}

  dispose(): void {
    this.disposed = true;
    this.pending.clear();
  }

  receive(event: CoraxEvent): void {
    if (this.disposed || event.sessionId !== this.sessionId) return;
    try {
      this.verify(event);
      if (event.seq <= this.cursor) return;
      if (!this.reading && this.follows(event)) {
        this.commit(event, false);
        return;
      }
      if (this.pending.has(event.seq)) return;
      if (this.pending.size >= limit) incomplete();
      this.pending.set(event.seq, event);
      if (!this.reading) void this.restore(false).catch(() => this.fail());
    } catch {
      this.fail();
    }
  }

  private fail(): void {
    if (this.disposed) return;
    this.dispose();
    this.failure();
  }

  private verify(event: CoraxEvent): void {
    const id =
      this.pending.get(event.seq)?.eventId ?? this.recent.get(event.seq);
    const seq = this.ids.get(event.eventId);
    if (
      event.sessionId !== this.sessionId ||
      event.threadId !== this.threadId ||
      (id !== undefined && id !== event.eventId) ||
      (seq !== undefined && seq !== event.seq)
    )
      incomplete();
  }

  private follows(event: CoraxEvent): boolean {
    return (event.previousSessionSeq ?? event.seq - 1) === this.cursor;
  }

  private commit(event: CoraxEvent, historical: boolean): void {
    if (this.disposed) incomplete();
    const live = this.pending.delete(event.seq);
    this.cursor = event.seq;
    this.recent.set(event.seq, event.eventId);
    this.ids.set(event.eventId, event.seq);
    if (this.recent.size > limit) {
      const oldest = this.recent.keys().next().value!;
      this.ids.delete(this.recent.get(oldest)!);
      this.recent.delete(oldest);
    }
    // A live frame can overlap a replay. Refresh its data normally, but do
    // not interrupt the user with a panel while restoring a selection or gap.
    this.deliver(event, historical && !live, !this.reading);
  }

  async restore(historical = true): Promise<void> {
    if (this.disposed || this.reading) incomplete();
    this.reading = true;
    this.replayChanged?.(true);
    for (let page = 0; page < 128; page++) {
      const required = Math.max(this.cursor, ...this.pending.keys());
      const result = await this.read(this.sessionId, this.cursor);
      if (
        this.disposed ||
        !result.ok ||
        result.sessionId !== this.sessionId ||
        !result.events ||
        typeof result.replayComplete !== "boolean" ||
        result.nextSeq !== (result.events.at(-1)?.seq ?? this.cursor) ||
        (!result.events.length && !result.replayComplete)
      )
        incomplete();
      const bySeq = new Map<number, string>();
      const pageIds = new Set<string>();
      let previous = this.cursor;
      for (const event of result.events) {
        this.verify(event);
        if (
          event.seq <= previous ||
          pageIds.has(event.eventId) ||
          (event.previousSessionSeq !== undefined &&
            event.previousSessionSeq !== previous)
        )
          incomplete();
        previous = event.seq;
        bySeq.set(event.seq, event.eventId);
        pageIds.add(event.eventId);
      }
      for (const [seq, event] of this.pending) {
        if (seq <= previous && bySeq.get(seq) !== event.eventId) incomplete();
        if (seq > previous && pageIds.has(event.eventId)) incomplete();
      }
      if (result.replayComplete && previous < required) incomplete();
      for (const event of result.events) this.commit(event, historical);
      if (!result.replayComplete) continue;
      // Frames arriving after this page's snapshot may themselves contain a gap.
      for (const event of [...this.pending.values()].sort(
        (a, b) => a.seq - b.seq,
      )) {
        this.verify(event);
        if (!this.follows(event)) break;
        this.commit(event, false);
      }
      if (!this.pending.size) {
        if (this.disposed) incomplete();
        this.reading = false;
        this.replayChanged?.(false);
        return;
      }
    }
    incomplete();
  }
}
