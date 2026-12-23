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
  const rounds = history.rounds.map(({ question, answers }) => ({
    question: clean(question),
    answers: answers.map(clean),
  }));
  const render = () =>
    rounds
      .map(
        ({ question, answers }) =>
          user + question + answers.map((value) => assistant + value).join(""),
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
    const { question, answers } = rounds[0]!;
    const output = answers.map((value) => assistant + value).join("");
    const prompt =
      fitReference(
        question,
        rawBytes -
          user.length -
          Math.min(Math.floor(rawBytes / 2), Buffer.byteLength(output)),
        encodedBytes -
          user.length -
          Math.min(Math.floor(encodedBytes / 2), encoded(output)),
      ) ||
      fitReference(
        question,
        rawBytes - user.length,
        encodedBytes - user.length,
      );
    content = prompt ? user + prompt : "";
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
