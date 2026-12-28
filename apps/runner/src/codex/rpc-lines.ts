import type { Readable } from "node:stream";

// Node can deliver a turn/start reply and an entire turn in one stdout chunk.
// Keep the remainder in this read, with backpressure on subsequent chunks,
// while the promise chain validates the reply and binds the active turn.
export function readRpcLines(
  input: Readable,
  receive: (line: string) => "turn/start" | void,
  oversized: () => void,
) {
  let buffer = "";
  let dropping = false;
  input.setEncoding("utf8");
  input.on("data", (chunk: string) => {
    let offset = 0;
    function consume() {
      while (offset < chunk.length) {
        const newline = chunk.indexOf("\n", offset);
        const end = newline < 0 ? chunk.length : newline;
        if (!dropping) {
          if (buffer.length + end - offset > 4 * 1024 * 1024) {
            oversized();
            dropping = true;
            buffer = "";
          } else buffer += chunk.slice(offset, end);
        }
        if (newline < 0) break;
        offset = newline + 1;
        const line = buffer;
        buffer = "";
        if (dropping) {
          dropping = false;
          continue;
        }
        if (receive(line) === "turn/start") {
          input.pause();
          // A nextTick scheduled *from* a microtask runs after the current
          // promise queue drains, including nested await continuations.
          queueMicrotask(() =>
            process.nextTick(() => {
              // EOF may auto-destroy the stream while we still own the
              // final read. Only an abort invalidates its remaining lines.
              if (!input.destroyed || input.readableEnded) consume();
            }),
          );
          return;
        }
      }
      if (input.isPaused() && !input.destroyed) input.resume();
    }
    consume();
  });
}
