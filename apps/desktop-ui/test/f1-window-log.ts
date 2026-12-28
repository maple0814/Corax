import {
  decodeCoraxRequestEnvelope,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  record,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
  type CoraxRequestEnvelope,
} from "@corax/protocol";

export type F1Wait = (
  name: string,
  predicate: () => unknown,
  ms?: number,
) => Promise<void>;
export type F1WindowLog = ReturnType<typeof f1WindowLog>;

// Debug-only observer. Every captured network frame uses the public decoder.
export function f1WindowLog(socket: WebSocket, wait: F1Wait) {
  const requests: CoraxRequestEnvelope[] = [],
    events: CoraxEvent[] = [];
  const frames: CoraxCommandResultEnvelope[] = [];
  const replies = new Map<string, CoraxCommandResultEnvelope>();
  const raws = new Map<string, string>();
  let invalid = false;
  function receive({ data }: MessageEvent<unknown>) {
    try {
      if (typeof data !== "string" || data.length > 1_048_576) throw Error();
      const value: unknown = JSON.parse(data);
      if (isCoraxCommandResultEnvelope(value) && frames.length < 256) {
        replies.set(value.requestId, value);
        frames.push(value);
      } else if (
        record(value) &&
        value.kind === "event" &&
        isCoraxEvent(value.event) &&
        (value.version === undefined ||
          value.version === value.event.version) &&
        events.length < 2048
      ) {
        events.push(value.event);
      } else invalid = true;
    } catch {
      invalid = true;
    }
  }
  socket.addEventListener("message", receive);
  const of = (type: string) => requests.filter((r) => r.command.type === type);
  async function query(
    command: CoraxCommand,
    requestId: string = crypto.randomUUID(),
  ) {
    if (replies.has(requestId)) throw Error("query_receipt_exists");
    socket.send(JSON.stringify({ version: 1, requestId, command }));
    await wait("query_result", () => replies.has(requestId));
    return replies.get(requestId)!;
  }
  return {
    socket,
    requests,
    events,
    frames,
    raws,
    of,
    query,
    get invalid() {
      return invalid;
    },
    sent(raw: string) {
      if (raw.length > 1_048_576 || requests.length >= 256)
        throw Error("request_limit");
      const value: unknown = JSON.parse(raw);
      const request = decodeCoraxRequestEnvelope(value);
      if (!request) throw Error("invalid_request");
      const previous = raws.get(request.requestId);
      if (previous !== undefined && previous !== raw)
        throw Error("changed_request");
      requests.push(request);
      raws.set(request.requestId, raw);
    },
    results: (type: string) => of(type).map((r) => replies.get(r.requestId)),
    async createLocal() {
      const result = await query({
        type: "session.create",
        historySource: "corax",
      });
      if (!result.ok || !result.sessionId || !result.threadId)
        throw Error("history_create");
      return result;
    },
    close: () => socket.removeEventListener("message", receive),
  };
}
