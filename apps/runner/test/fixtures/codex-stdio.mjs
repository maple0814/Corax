import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";

const mode = process.env.CORAX_APP_SERVER_TEST_MODE;
const capture = process.env.CORAX_CAPTURE_PATH;
if (mode === "crash_before_initialize") process.exit(17);

const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\r\n`);
const approval = {
  id: 42,
  method: "item/fileChange/requestApproval",
  params: {
    threadId: "probe-thread",
    turnId: "probe-turn",
    itemId: "probe-item",
    startedAtMs: 1,
  },
};

for await (const line of createInterface({ input: process.stdin })) {
  if (capture) appendFileSync(capture, `${line}\n`);
  const { method, id, params } = JSON.parse(line);
  if (method === "initialize") {
    if (mode === "timeout") continue;
    if (mode === "malformed") {
      process.stdout.write("{broken\n");
      continue;
    }
    if (mode === "auth" || mode === "initialize_error") {
      const error =
        mode === "auth"
          ? { code: 401, message: "unauthorized fixture-private-detail" }
          : { code: -32001, message: "fake initialize rejected" };
      send({ id, error });
      continue;
    }
    if (mode === "collision")
      send({ id, method: "item/commandExecution/requestApproval", params: {} });
    if (mode === "request" || mode === "duplicate_request") send(approval);
    if (mode === "duplicate_request") send(approval);
    send({ id, result: { userAgent: "codex/0.177.4" } });
  } else if (method === "initialized" && mode === "crash_after_initialize") {
    process.exit(23);
  } else if (method === "thread/start") {
    send({ id, result: { thread: { id: "fake-thread" } } });
  } else if (method === "thread/list") {
    const [threadId] = params.includedThreadIds;
    if (
      params.includedThreadIds.length !== 1 ||
      params.sourceKinds?.length !== 1 ||
      params.sourceKinds[0] !== "appServer" ||
      params.useStateDbOnly !== true ||
      params.limit !== 1
    ) {
      send({ id, error: { code: -32602, message: "unbounded lookup" } });
      continue;
    }
    const thread = {
      id: threadId === "wrong-id" ? "other" : threadId,
      cwd: threadId === "outside" ? dirname(process.cwd()) : process.cwd(),
    };
    send({
      id,
      result: {
        data: threadId === "ephemeral" ? [] : [thread],
        nextCursor: threadId === "more" ? "next" : null,
      },
    });
  } else if (method === "model/list") {
    send({
      id,
      result: {
        data: [
          {
            id: "gpt-5-codex",
            model: "gpt-5-codex",
            displayName: "GPT-5 Codex",
            hidden: false,
            supportedReasoningEfforts: [
              { reasoningEffort: "medium" },
              { reasoningEffort: "high" },
            ],
            defaultReasoningEffort: "medium",
          },
        ],
      },
    });
  }
}
