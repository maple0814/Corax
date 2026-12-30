import assert from "node:assert/strict";
import test from "node:test";
import {
  SESSION_PREVIEW_LIMIT,
  sessionReplyPreview,
} from "../src/features/sessions/session-preview.js";
import type { TranscriptMessage, TranscriptPage } from "@corax/protocol";

function assistant(
  id: string,
  text: string,
  extra: Partial<TranscriptMessage> = {},
): TranscriptMessage {
  return { id, role: "assistant", text, firstSeq: 1, ...extra };
}
function page(messages: TranscriptMessage[], complete = true): TranscriptPage {
  return {
    messages,
    throughSeq: messages.at(-1)?.lastSeq ?? messages.at(-1)?.firstSeq ?? 0,
    complete,
    ...(!complete ? { beforeSeq: messages[0]?.firstSeq } : {}),
  };
}

test("preview joins only the latest complete assistant turn", () => {
  assert.equal(
    sessionReplyPreview(
      page([
        { id: "q", role: "user", text: "question", firstSeq: 1 },
        assistant("a1", "First part", { replyTurnId: "turn-a" }),
        assistant("a2", "Last part", { replyTurnId: "turn-a", firstSeq: 2 }),
      ]),
    ),
    "First part\n\nLast part",
  );
});

test("preview does not fall back to an older reply after a new request", () => {
  assert.equal(
    sessionReplyPreview(
      page([
        assistant("a", "Earlier answer", { replyTurnId: "turn-a" }),
        { id: "q", role: "user", text: "new request", firstSeq: 2 },
      ]),
    ),
    undefined,
  );
});

test("preview omits streaming or incomplete latest output", () => {
  assert.equal(
    sessionReplyPreview(
      page([assistant("a", "Streaming answer", { streaming: true })]),
    ),
    undefined,
  );
  assert.equal(
    sessionReplyPreview(
      page([assistant("a", "Interrupted answer", { incomplete: "stopped" })]),
    ),
    undefined,
  );
});

test("preview is bounded by Unicode characters", () => {
  const text = "界".repeat(SESSION_PREVIEW_LIMIT + 20);
  assert.equal(
    sessionReplyPreview(page([assistant("a", text)])),
    `${"界".repeat(SESSION_PREVIEW_LIMIT)}…`,
  );
});

test("preview omits an answer that may continue before a truncated page", () => {
  assert.equal(
    sessionReplyPreview(
      page(
        [
          assistant("a", "Visible continuation", {
            replyTurnId: "turn-a",
            firstSeq: 12,
          }),
        ],
        false,
      ),
    ),
    undefined,
  );
});
