import { createHash } from "node:crypto";
import {
  prefix,
  separator,
  standaloneRequest,
} from "../../apps/runner/src/security/history-visibility.js";

const digest = (request: string, history?: string) =>
  createHash("sha256")
    .update(JSON.stringify([request, history ?? null]))
    .digest("hex");

export function roundtripRequests(first: string, second: string) {
  const questions = [
    `No tools, no files, no delegation. Remember the first reference. Reply only RECORDED, without the reference. First reference: ${first}`,
    `No tools, no files, no delegation. Remember the second reference. Reply only with the first reference from my first message. Second reference: ${second}`,
    "No tools, no files, no delegation. From my earlier messages, reply only with the second reference followed by one space and the first reference. No punctuation.",
  ];
  const answers = ["RECORDED", first, `${second} ${first}`];
  return questions.map((text, index) => {
    const history = questions
      .slice(0, index)
      .map((q, i) => `User: ${q}\nAssistant: ${answers[i]}`)
      .join("\n");
    return {
      text,
      answer: answers[index],
      expectedDigest: digest(text, history || undefined),
    };
  });
}

// The parent only passes a digest. Check the entire reference, independent of
// JSON key order, before the native client can send the request.
export function matchesRoundtrip(text: string, expectedDigest?: string) {
  const request = standaloneRequest(text);
  if (!request || !expectedDigest) return false;
  const ref = JSON.parse(
    text.slice(prefix.length, text.indexOf(separator, prefix.length)),
  ) as Record<string, string>;
  return (
    ref.workspace === "workspace" &&
    Object.keys(ref).every((key) => key === "workspace" || key === "history") &&
    digest(request, ref.history) === expectedDigest
  );
}
