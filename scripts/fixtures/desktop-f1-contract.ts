import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { coldModels } from "./local-cold-contract.js";
import { f1ToolInstruction } from "./desktop-f1-tool.js";

export type WindowMode = "synthetic" | "real";
export type WindowLeg = "first" | "second" | "return" | "reopen";
export type WindowCheckpoint = { checkpoint: string; eventCount: number };
export type F1Options = {
  f1: WindowMode;
  seed: string;
  checkpoint?: string;
  other?: string;
};
export const windowCounts = {
  first: 3,
  second: 1,
  return: 0,
  reopen: 1,
} as const;
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function verifyWindowPrefix(
  identity: string,
  events: unknown[],
  previous: WindowCheckpoint,
  nextMessageSeq: number,
) {
  assert(
    Number.isSafeInteger(previous.eventCount) &&
      previous.eventCount > 0 &&
      Number.isSafeInteger(nextMessageSeq) &&
      previous.eventCount < nextMessageSeq &&
      nextMessageSeq <= events.length &&
      /^[a-f0-9]{64}$/.test(previous.checkpoint),
    "history_checkpoint_boundary",
  );
  const prefix = hash(
    JSON.stringify([identity, events.slice(0, previous.eventCount)]),
  );
  assert.equal(prefix, previous.checkpoint, "history_changed_prefix");
  return prefix;
}
export function windowMode(args: string[]) {
  if (args[0] !== "--f1-window") return;
  if (args.length !== 2 || !["--real", "--synthetic"].includes(args[1]))
    throw Error("invalid_f1_mode");
  return args[1] === "--real" ? ("real" as const) : ("synthetic" as const);
}
export const newSeed = () => (randomUUID() + randomUUID()).replaceAll("-", "");
export function windowContract(seed: string | undefined) {
  assert(seed && /^[a-f0-9]{64}$/.test(seed));
  const a = "F1_" + seed.slice(0, 32),
    b = "F1_" + seed.slice(32);
  assert(a !== b);
  const safe = "No tools, files or delegation. ";
  const rule = "重复回调不能重复记账";
  return {
    a,
    b,
    rule,
    models: coldModels,
    first: [
      safe +
        "Remember this marker. Reply only RECORDED without repeating it. FIRST_MARK: " +
        a,
      safe +
        "Output BLUE exactly 320 times separated only by single spaces. Do not add any other text.",
      safe +
        "Remember the exact Chinese constraint after RULE. Reply only with the exact marker from my first message. RULE: " +
        rule,
    ],
    second: safe + "Remember this marker. Reply only STORED. OTHER_MARK: " + b,
    reopen:
      f1ToolInstruction +
      "From the public history, reply with the exact FIRST_MARK value, then one space, then the exact Chinese text after RULE. No punctuation or other text.",
  };
}
export type WindowContract = ReturnType<typeof windowContract>;

// The stop action intentionally cuts the BLUE response before completion. A
// valid prefix still has to consist solely of whole BLUE tokens, with exactly
// one separator, and may contain at most the requested 320 tokens.
export function isBluePrefix(value: string): boolean {
  if (!value || value.length > "BLUE ".repeat(320).length) return false;
  const complete = value.endsWith(" ") ? value.slice(0, -1) : value;
  if (!complete || complete.split(" ").some((token) => token !== "BLUE"))
    return false;
  const count = complete.split(" ").length;
  return (
    count > 0 &&
    count <= 320 &&
    value === "BLUE ".repeat(count).slice(0, value.length)
  );
}
export function reference(c: WindowContract, answers: string[]) {
  assert(
    answers.length === 3 &&
      answers[0].trim() === "RECORDED" &&
      answers[2].trim() === c.a,
  );
  const fragment = answers[1];
  assert(isBluePrefix(fragment.trimStart()));
  return c.first
    .map(
      (q, i) =>
        "User: " +
        q +
        "\nAssistant: " +
        (i === 1 ? "[turn.interrupted]\n" : "") +
        answers[i],
    )
    .join("\n");
}
export function windowInputs(
  c: WindowContract,
  leg: WindowLeg,
  history?: string,
) {
  assert((leg === "reopen") === !!history);
  const questions =
    leg === "first"
      ? c.first
      : leg === "second"
        ? [c.second]
        : leg === "reopen"
          ? [c.reopen]
          : [];
  return (
    questions
      .map((q) => hash(JSON.stringify([q, history ?? null])))
      .join(":") || undefined
  );
}
