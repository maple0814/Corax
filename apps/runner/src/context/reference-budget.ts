import type { MemoryRecord } from "@corax/protocol";
import type { RecentHistory } from "../persistence/store-port.js";
import { redactSensitiveText } from "../security/redaction.js";

function encoded(text: string): number {
  return Buffer.byteLength(JSON.stringify(text)) - 2;
}

export function fitReference(
  text: string,
  rawBytes: number,
  encodedBytes: number,
): string {
  let end = 0;
  for (const point of text) {
    rawBytes -= Buffer.byteLength(point);
    encodedBytes -= encoded(point);
    if (rawBytes < 0 || encodedBytes < 0) break;
    end += point.length;
  }
  return text.slice(0, end);
}

export type MemoryEntry = Pick<
  MemoryRecord,
  "id" | "key" | "value" | "scope" | "source"
>;

// The memory array is itself a string inside the reference JSON. Budget the
// brackets, separators and outer escaping without cutting through a record.
export function fitMemory(
  records: readonly MemoryEntry[],
  rawBytes: number,
  encodedBytes: number,
) {
  const rows: string[] = [];
  rawBytes -= 2;
  encodedBytes -= 2;
  let redacted = false;
  for (const record of records) {
    const row = JSON.stringify(record);
    if (redactSensitiveText(row, Number.MAX_SAFE_INTEGER) !== row) {
      redacted = true;
      break;
    }
    const comma = rows.length ? 1 : 0;
    rawBytes -= Buffer.byteLength(row) + comma;
    encodedBytes -= encoded(row) + comma;
    if (rawBytes < 0 || encodedBytes < 0) break;
    rows.push(row);
  }
  return {
    content: rows.length ? "[" + rows.join(",") + "]" : "",
    truncated: rows.length < records.length,
    redacted,
  };
}

export function fitHistory(
  history: RecentHistory,
  rawBytes: number,
  encodedBytes: number,
) {
  let redacted = false;
  const clean = (text: string) => {
    const result = redactSensitiveText(text, Number.MAX_SAFE_INTEGER);
    redacted ||= result !== text;
    return result;
  };
  const user = "User: ";
  const assistant = "\nAssistant: ";
  const rounds = history.rounds.map(({ question, answers, noReply }) => ({
    question: clean(question),
    answers: answers.map(clean),
    note: noReply ? `\nCorax: [${noReply}]` : "",
  }));
  const render = () =>
    rounds
      .map(
        ({ question, answers, note }) =>
          user +
          question +
          note +
          answers.map((value) => assistant + value).join(""),
      )
      .join("\n");
  let content = render();
  let truncated = history.truncated;
  while (
    rounds.length &&
    (Buffer.byteLength(content) > rawBytes || encoded(content) > encodedBytes)
  ) {
    truncated = true;
    if (rounds.length > 1) {
      rounds.shift();
      content = render();
      continue;
    }
    // Always keep the latest question first. If both sides are large, reserve
    // up to half the available space for labelled assistant messages.
    const { question, answers, note } = rounds[0]!;
    // Keep the outcome whole even if the latest question exhausts the budget.
    const promptBytes = rawBytes - user.length - Buffer.byteLength(note);
    const promptEncoded = encodedBytes - user.length - encoded(note);
    const output = answers.map((value) => assistant + value).join("");
    const prompt =
      fitReference(
        question,
        promptBytes -
          Math.min(Math.floor(rawBytes / 2), Buffer.byteLength(output)),
        promptEncoded - Math.min(Math.floor(encodedBytes / 2), encoded(output)),
      ) || fitReference(question, promptBytes, promptEncoded);
    content = prompt ? user + prompt + note : "";
    if (!content) break;
    for (const answer of answers) {
      const part = fitReference(
        answer,
        rawBytes - Buffer.byteLength(content + assistant),
        encodedBytes - encoded(content + assistant),
      );
      if (part) content += assistant + part;
      if (part !== answer) break;
    }
    break;
  }
  return { content, redacted, truncated };
}
