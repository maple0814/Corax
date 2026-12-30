import { invalidResponse } from "./response-fields.js";

// CR, LF and CRLF are all SSE line endings. A network read need not end on
// a character, a line, or an event boundary.
class EventLines {
  // Bound one event, not an entire response or an arbitrary network chunk.
  // Count comments, ignored fields and every data line before joining them.
  private bytes = 0;
  private line = "";
  private afterCR = false;
  private data: string[] = [];

  *push(chunk: string) {
    for (const ch of chunk) {
      if (this.afterCR && ch === "\n") {
        if (this.bytes > 0 && ++this.bytes > 1024 * 1024) invalidResponse();
        this.afterCR = false;
        continue;
      }
      this.afterCR = ch === "\r";
      this.bytes += ch.charCodeAt(0) < 128 ? 1 : Buffer.byteLength(ch);
      if (this.bytes > 1024 * 1024) invalidResponse();
      if (!this.afterCR && ch !== "\n") {
        this.line += ch;
        continue;
      }
      const line = this.line;
      this.line = "";
      if (!line) this.bytes = 0;
      if (!line && this.data.length) {
        yield this.data.join("\n");
        this.data = [];
      } else if (line.startsWith("data:")) {
        this.data.push(line.slice(5).replace(/^ /, ""));
      } else if (line === "data") this.data.push("");
      else if (/^event:\s*error\s*$/.test(line)) invalidResponse();
    }
  }
}

export async function* providerEvents(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const lines = new EventLines();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) return invalidResponse(); // EOF without [DONE]
      let decoded: string;
      try {
        decoded = decoder.decode(chunk.value, { stream: true });
      } catch {
        return invalidResponse();
      }
      for (const data of lines.push(decoded)) {
        signal.throwIfAborted();
        if (data.trim() === "[DONE]") return;
        yield data;
      }
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}
