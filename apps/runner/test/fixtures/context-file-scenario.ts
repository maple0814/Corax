import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { isCoraxEvent, isPlanView } from "@corax/protocol";
import { read } from "./executor-choice.js";
import type { Client } from "./context-projects.js";
import { prepare, mark } from "./context-projects.js";
import { waitForMessage } from "./runner-server.js";

export const sameNameFile = "input.txt";
export const fileDigest = (input: string) =>
  createHash("sha256").update(input).digest("hex");

export function materials(cwd: string) {
  const local = prepare(cwd);
  const body = `file-${mark()}`;
  writeFileSync(join(cwd, sameNameFile), body);
  return { ...local, body, output: `tool-${mark()}` };
}
export type Materials = ReturnType<typeof materials>;

export async function toolReceipt(
  { send, agent }: Client,
  sessionId: string,
  output: string,
) {
  const { turnId } = await send({
    type: "turn.send",
    sessionId,
    text: "read result",
  });
  assert(turnId);
  agent.emitNotification("item/completed", {
    threadId: agent.carrier,
    turnId,
    item: {
      type: "commandExecution",
      id: "tool",
      command: "check",
      status: "completed",
      exitCode: 0,
      aggregatedOutput: output,
    },
  });
  agent.finish(turnId);
}

export async function approveInput(
  { send, agent, socket }: Client,
  sessionId: string,
  file = sameNameFile,
) {
  const { turnId, error } = await send({
    type: "turn.send",
    sessionId,
    text: "@codex inspect approved input",
  });
  assert(turnId, error?.code);
  const draft = {
    summary: "inspect",
    risks: [],
    steps: [{ ...read, workspaceScope: [file] }],
  };
  const revised = waitForMessage(
    socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "plan.revised",
  );
  agent.emitNotification("item/agentMessage/delta", {
    threadId: agent.carrier,
    turnId,
    itemId: "draft",
    delta: JSON.stringify(draft),
  });
  agent.finish(turnId);
  const { event } = await revised;
  assert(isCoraxEvent(event) && isPlanView(event.payload));
  const { revisionId, hash } = event.payload.revision;
  const scope = { sessionId, revisionId, hash };
  assert(!(await send({ ...scope, type: "run.start" })).ok);
  assert(
    (await send({ ...scope, type: "plan.review", decision: "approved" })).ok,
  );
  const done = waitForMessage(
    socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "workflow.graph",
  );
  assert((await send({ ...scope, type: "run.start" })).ok);
  await done;
}

export function assertFileReceipt(
  facts: readonly { state: string; inputs?: unknown }[],
  body: string,
) {
  assert.deepEqual(
    facts.filter((f) => f.state === "dispatch").map((f) => f.inputs),
    [
      [
        {
          file: sameNameFile,
          bytes: Buffer.byteLength(body),
          sha256: fileDigest(body),
        },
      ],
    ],
  );
}
