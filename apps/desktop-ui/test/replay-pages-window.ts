import {
  isCoraxCommandResultEnvelope,
  isUsage,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
} from "@corax/protocol";

// The debug window watches the application's own replies. It must never
// request a page, modify a frame, or feed a reply back into the application.
export function watchReplayPages() {
  const pages: { cursor: number; reply?: CoraxCommandResultEnvelope }[] = [];
  const pending = new Set<() => void>();
  function observe(socket: WebSocket, requestId: string, cursor: number) {
    const page: (typeof pages)[number] = { cursor };
    pages.push(page);
    function stop() {
      socket.removeEventListener("message", receive);
      pending.delete(stop);
    }
    function receive({ data }: MessageEvent<string>) {
      const reply: unknown = JSON.parse(data);
      if (!isCoraxCommandResultEnvelope(reply) || reply.requestId !== requestId)
        return;
      page.reply = reply;
      stop();
    }
    pending.add(stop);
    socket.addEventListener("message", receive);
  }
  function verify(live: CoraxEvent[], lastTurn: string) {
    if (pages.length !== 3 || pending.size)
      throw new Error("replay_page_count");
    let offset = 0;
    let previous = 0;
    let usage = 0;
    for (const [i, { cursor, reply }] of pages.entries()) {
      if (
        cursor !== previous ||
        !reply?.ok ||
        reply.sessionId !== live[0]?.sessionId ||
        reply.replayComplete !== (i === 2) ||
        !reply.events?.length ||
        reply.events.length !== (i === 2 ? live.length - offset : 256) ||
        reply.nextSeq !== reply.events.at(-1)?.seq
      )
        throw new Error("replay_page_cursor");
      for (const item of reply.events) {
        const expected = live[offset++];
        if (
          !expected ||
          item.seq <= previous ||
          item.previousSessionSeq !== previous ||
          fingerprint(item) !== fingerprint(expected)
        )
          throw new Error("replay_page_mismatch");
        previous = item.seq;
        if (item.type !== "agent.observed" || item.payload.kind !== "usage")
          continue;
        const value = item.payload.usage;
        usage++;
        if (
          item.turnId !== lastTurn ||
          !isUsage(value) ||
          value.input !== usage ||
          value.total !== 1000 + usage ||
          value.window !== 4096
        )
          throw new Error("replay_usage_order");
      }
    }
    if (usage !== 520 || offset !== live.length)
      throw new Error("replay_page_missing");
  }
  return {
    observe,
    verify,
    dispose: () => {
      for (const stop of pending) stop();
    },
  };
}

export function fingerprint(event: CoraxEvent) {
  return JSON.stringify([
    event.version,
    event.eventId,
    event.seq,
    event.previousSessionSeq,
    event.sessionId,
    event.threadId,
    event.turnId,
    event.itemId,
    event.type,
    event.occurredAt,
    event.payload,
  ]);
}
