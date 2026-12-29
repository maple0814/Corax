// Offline stdio fixture for the native write receipt probe. No network or model.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const send = (value) =>
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...value }) + "\n");
const model = "sunhub/gpt-6.2-astra";
const threadId = randomUUID(),
  turnId = randomUUID(),
  itemId = randomUUID();
const scope = { threadId, turnId };
const tool = {
  id: itemId,
  type: "fileChange",
  changes: [
    {
      path: join(
        process.cwd(),
        process.env.CORAX_WRITE_NEGATIVE === "scope"
          ? "other.txt"
          : "corax-approval-probe.txt",
      ),
      kind: { type: "add" },
      diff: "+CORAX_RUNNER_APPROVAL_PROBE",
    },
  ],
};
let hasStarted = false,
  hasWritten = false;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p, result } = JSON.parse(line);
  const reply = (value) => send({ id, result: value });
  const notify = (method, params) => send({ method, params });
  if (method === "initialize") reply({ userAgent: "codex/0.177.4" });
  else if (method === "initialized") continue;
  else if (method === "collaborationMode/list")
    reply({ data: [{ mode: "default" }, { mode: "plan" }] });
  else if (method === "model/list")
    reply({
      data: [
        {
          model,
          displayName: model,
          supportedReasoningEfforts: [{ reasoningEffort: "medium" }],
          defaultReasoningEffort: "medium",
          isDefault: true,
        },
      ],
    });
  else if (method === "thread/start") {
    assert(
      !hasStarted &&
        p.ephemeral === false &&
        p.threadSource === "user" &&
        p.cwd === process.cwd() &&
        p.approvalPolicy === "on-request" &&
        p.sandbox === "read-only",
    );
    hasStarted = true;
    reply({
      thread: {
        id: threadId,
        cwd: process.cwd(),
        source: "vscode",
        ephemeral: false,
        turns: [],
      },
      cwd: process.cwd(),
      model,
      approvalPolicy: "on-request",
      sandbox: { type: "readOnly" },
    });
  } else if (method === "turn/start") {
    assert(
      hasStarted &&
        p.threadId === threadId &&
        p.model === model &&
        p.effort === "medium",
    );
    reply({ turn: { id: turnId } });
    notify("turn/started", {
      threadId,
      turn: { id: turnId, status: "inProgress" },
    });
    notify("item/started", {
      ...scope,
      item: { ...tool, status: "inProgress" },
    });
    send({
      id: 42,
      method: "item/fileChange/requestApproval",
      params: { ...scope, itemId, startedAtMs: 1 },
    });
  } else if (!method && id === 42 && result?.decision === "accept") {
    assert(!hasWritten);
    hasWritten = true;
    writeFileSync(tool.changes[0].path, "CORAX_RUNNER_APPROVAL_PROBE\n", {
      flag: "wx",
      mode: 0o600,
    });
    notify("item/completed", {
      ...scope,
      item: { ...tool, status: "completed" },
    });
    notify("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
  } else throw new Error("native_write_fixture_unexpected");
}
