#!/usr/bin/env node
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { basename } from "node:path";
const cwd = process.cwd();
if (basename(cwd) !== "unassociated-workspace") process.exit(2);
const threadId = randomUUID(),
  turnId = randomUUID();
const emit = (frame) => process.stdout.write(JSON.stringify(frame) + "\n");
const input = createInterface({ input: process.stdin });
input.on("close", () => process.exit(0));
input.on("line", (line) => {
  const { method, id, params } = JSON.parse(line);
  if (!Number.isSafeInteger(id)) return;
  const reply = (result) => emit({ id, result });
  if (method === "initialize") return reply({ userAgent: "fixture/0.177.4" });
  if (method === "collaborationMode/list")
    return reply({ data: [{ mode: "plan" }, { mode: "default" }] });
  if (method === "model/list")
    return reply({
      data: [
        {
          model: "fixture",
          displayName: "fixture",
          isDefault: true,
          supportedReasoningEfforts: [],
        },
      ],
    });
  if (
    method === "thread/start" &&
    params.cwd === cwd &&
    params.threadSource === "user" &&
    params.config?.project_doc_max_bytes === 0 &&
    params.ephemeral === false
  )
    return reply({
      thread: {
        id: threadId,
        cwd,
        source: "vscode",
        ephemeral: false,
        turns: [],
      },
      model: "fixture",
      cwd,
      sandbox: { type: "readOnly" },
      approvalPolicy: "on-request",
    });
  if (method === "turn/start" && params.threadId === threadId) {
    const body = JSON.stringify(params);
    const next = body.includes("CORAX_CHAT_CONTINUE");
    if (
      !body.includes("CORAX_CHAT_QUESTION") ||
      (next && !body.includes("CORAX_CHAT_ACK"))
    )
      return emit({ id, error: { code: -32602, message: "context" } });
    reply({ turn: { id: turnId } });
    setTimeout(() => {
      emit({
        method: "item/agentMessage/delta",
        params: {
          threadId,
          turnId,
          itemId: "answer",
          delta: next ? "CORAX_CONTINUED_ACK" : "CORAX_CHAT_ACK",
        },
      });
      emit({
        method: "turn/completed",
        params: { threadId, turn: { id: turnId, status: "completed" } },
      });
    }, 100);
    return;
  }
  emit({ id, error: { code: -32601, message: "unsupported" } });
});
