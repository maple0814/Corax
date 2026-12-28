import {
  decodeCoraxRequestEnvelope,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
} from "@corax/protocol";
import { fingerprint } from "./replay-pages-window.js";

// Only the isolated WebView loses events. The runner and its log are unmodified.
export function watchIntervention() {
  const sockets = new Set<WebSocket>();
  const events: CoraxEvent[] = [];
  const missed: CoraxEvent[] = [];
  let dropping: WebSocket | undefined;
  let cursor: CoraxEvent | undefined;
  let pending: string | undefined;
  let reply: CoraxCommandResultEnvelope | undefined;
  let invalid = false;
  let pages = 0;
  let initial: string | undefined;
  function receive(this: WebSocket, frame: MessageEvent<string>) {
    const msg = JSON.parse(frame.data);
    if (msg.kind === "event") {
      if (!isCoraxEvent(msg.event)) {
        invalid = true;
        return;
      }
      events.push(msg.event);
      if (this === dropping) {
        missed.push(msg.event);
        frame.stopImmediatePropagation();
      } else cursor = msg.event;
    } else if (initial && msg.requestId === initial) {
      if (
        !isCoraxCommandResultEnvelope(msg) ||
        !msg.ok ||
        !msg.replayComplete ||
        msg.nextSeq !== (cursor?.seq ?? 0) ||
        msg.events?.length !== events.length ||
        msg.events.some((e, i) => fingerprint(e) !== fingerprint(events[i]))
      )
        invalid = true;
      initial = undefined;
    } else if (pending && msg.requestId === pending) {
      if (!isCoraxCommandResultEnvelope(msg) || reply) invalid = true;
      else reply = msg;
    }
  }
  function observe(socket: WebSocket, raw: string) {
    if (!sockets.has(socket)) {
      socket.addEventListener("message", receive, true);
      sockets.add(socket);
    }
    const request = decodeCoraxRequestEnvelope(JSON.parse(raw));
    if (!request) throw Error("invalid_probe_request");
    const { command } = request;
    if (command.type === "session.replay") {
      // Creating the group also opens its stream, always at cursor zero.
      if (sockets.size === 1) {
        if (
          initial ||
          command.lastSeq !== 0 ||
          command.historySource !== "corax"
        )
          invalid = true;
        initial = request.requestId;
        return command;
      }
      if (
        initial ||
        pending ||
        !cursor ||
        command.historySource !== "corax" ||
        command.sessionId !== cursor.sessionId ||
        command.lastSeq !== cursor.seq
      )
        invalid = true;
      pending = request.requestId;
      pages++;
    }
    if (command.type === "attempt.retry") dropping = socket;
    return command;
  }
  function verify(page: number, sessionId: string) {
    if (
      invalid ||
      pages !== page ||
      cursor?.sessionId !== sessionId ||
      !reply?.ok ||
      !reply.replayComplete ||
      reply.sessionId !== sessionId ||
      reply.events?.length !== missed.length ||
      reply.nextSeq !== (missed.at(-1) ?? cursor).seq ||
      (page === 1 ? missed.length !== 0 : !missed.length)
    )
      throw Error("replay_scope");
    let previous = cursor.seq;
    for (const [i, event] of reply.events.entries()) {
      if (
        event.previousSessionSeq !== previous ||
        event.seq <= previous ||
        event.sessionId !== sessionId ||
        event.threadId !== cursor.threadId ||
        fingerprint(event) !== fingerprint(missed[i])
      )
        throw Error("replay_mismatch");
      previous = event.seq;
    }
    pending = reply = undefined;
  }
  return {
    sockets,
    events,
    missed,
    observe,
    verify,
    received: () => !!reply,
    dispose() {
      for (const socket of sockets)
        socket.removeEventListener("message", receive, true);
    },
  };
}
