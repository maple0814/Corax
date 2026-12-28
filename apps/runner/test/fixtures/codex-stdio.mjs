import { appendFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";

const mode = process.env.CORAX_APP_SERVER_TEST_MODE;
let mainCount = 0;
let activeThreadId;
let activeTurnId;
let finishTool;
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
  const { method, id, params, result } = JSON.parse(line);
  if (id === 42 && !method && result?.decision) {
    if (
      [
        "approval_offer_file_side_effect",
        "approval_offer_file_side_effect_hold",
      ].includes(mode) &&
      result.decision === "accept"
    ) {
      appendFileSync(process.env.CORAX_SIDE_EFFECT_LOG, "accepted\n");
      writeFileSync(
        process.env.CORAX_SIDE_EFFECT_PATH,
        "corax-native-fixture-sentinel\n",
        { flag: "wx" },
      );
    }
    if (
      mode !== "approval_root" &&
      mode !== "approval_offer_file_side_effect_hold" &&
      activeThreadId &&
      activeTurnId
    ) {
      send({
        method: "item/completed",
        params: {
          threadId: activeThreadId,
          turnId: activeTurnId,
          item: { type: "agentMessage", text: "approval handled" },
        },
      });
      send({
        method: "turn/completed",
        params: {
          threadId: activeThreadId,
          turn: { id: activeTurnId, status: "completed" },
        },
      });
    }
  } else if (method === "initialize") {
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
    setTimeout(() => process.exit(23), 100);
  } else if (method === "collaborationMode/list") {
    if (mode === "crash_during_modes") process.exit(24);
    if (mode === "mode_error") {
      send({ id, error: { code: -32601, message: "unsupported" } });
      continue;
    }
    send({
      id,
      result: {
        data: [
          { mode: "plan" },
          { mode: mode === "duplicate_mode" ? "plan" : "default" },
        ],
      },
    });
  } else if (method === "thread/start") {
    const worker = params.approvalPolicy === "never";
    const collision = mode === "collision_worker" || mode === "collision_main";
    const cwd = params.cwd;
    const thread = {
      id: worker && !collision ? "worker" : "fake-thread",
      cwd,
      source: "vscode",
      ephemeral:
        params.threadSource === "user" ? params.ephemeral === true : true,
      turns: [],
    };
    if (mode === "carrier_retry") {
      if (++mainCount === 1) {
        send({ id, error: { code: -32602, message: "thread refused" } });
        continue;
      }
      thread.id = "retry-thread";
    }
    if (mode === "approval_decline" || mode === "repeat_id")
      thread.id = "seed-thread";
    if (mode === "wrong_root") thread.cwd = dirname(cwd);
    if (mode === "persistent") thread.ephemeral = false;
    if (mode === "temporary") thread.ephemeral = true;
    if (params.threadSource !== undefined)
      thread.threadSource = params.threadSource;
    if (mode === "child") thread.parentThreadId = "other";
    if (mode === "nested_source") thread.source = { subAgent: "review" };
    if (mode === "missing_source") delete thread.source;
    if (mode === "agent_role") thread.agentRole = "reviewer";
    if (mode === "agent_nickname") thread.agentNickname = "nested";
    if (mode === "malformed_origin") thread.threadSource = ["subagent"];
    if (mode === "nonempty") thread.turns.push({ id: "old" });
    const result = {
      thread,
      ...(mode === "carrier_conflict" ? { threadId: "other-thread" } : {}),
      ...(mode === "carrier_retry" ? { threadId: thread.id } : {}),
      cwd,
      model: mode === "other_model" ? "unrequested" : "fixture",
      approvalPolicy:
        mode === "wrong_approval" ? "on-failure" : params.approvalPolicy,
      sandbox: { type: mode === "writable" ? "workspaceWrite" : "readOnly" },
    };
    if (mode === "models" && !worker) {
      thread.id = "main-" + ++mainCount;
      result.model = ["first", "second", "unsafe value"][mainCount - 1];
    }
    send({ id, result });
  } else if (method === "turn/start") {
    if (
      mode === "models" &&
      (params.model === "refused" ||
        params.collaborationMode?.settings?.model === "refused")
    ) {
      send({ id, error: { code: -32602, message: "unavailable" } });
      continue;
    }
    const threadId = params.threadId;
    const turnId = mode === "reuse_turn" ? "prior" : "turn-" + id;
    activeThreadId = threadId;
    activeTurnId = turnId;
    if (mode === "approval_before_start_reply")
      send({
        id: 42,
        method: "item/commandExecution/requestApproval",
        params: {
          threadId,
          turnId,
          itemId: "item",
          startedAtMs: 1,
          command: "fixture",
          cwd: process.cwd(),
          kind: "command",
          availableDecisions: ["decline"],
        },
      });
    if (mode === "wrong_turn_root") {
      send({ id, result: { turn: { id: turnId, rootTurnId: "previous" } } });
      continue;
    }
    send({ id, result: { turn: { id: turnId } } });
    if (mode === "local_tool") {
      const scope = { threadId, turnId };
      const tool = {
        type: "commandExecution",
        id: "tool-one",
        command: "sleep 2",
      };
      send({
        method: "turn/started",
        params: { threadId, turn: { id: turnId, status: "inProgress" } },
      });
      send({
        method: "item/started",
        params: {
          ...scope,
          item: { id: "prompt", type: "userMessage", content: params.input },
        },
      });
      send({
        method: "item/agentMessage/delta",
        params: {
          ...scope,
          itemId: "progress",
          delta: "Starting the command.",
        },
      });
      send({
        method: "item/completed",
        params: {
          ...scope,
          item: {
            id: "progress",
            type: "agentMessage",
            text: "Starting the command.",
          },
        },
      });
      send({
        method: "item/started",
        params: { ...scope, item: { ...tool, status: "inProgress" } },
      });
      // A test-only barrier, released by the first catalogue read after socket closure.
      finishTool = () => {
        send({
          method: "item/completed",
          params: {
            ...scope,
            item: {
              ...tool,
              status: "completed",
              exitCode: 0,
              aggregatedOutput: "",
            },
          },
        });
        send({
          method: "item/agentMessage/delta",
          params: { ...scope, itemId: "answer", delta: "DONE" },
        });
        send({
          method: "item/completed",
          params: {
            ...scope,
            item: { id: "answer", type: "agentMessage", text: "DONE" },
          },
        });
        send({
          method: "turn/completed",
          params: { threadId, turn: { id: turnId, status: "completed" } },
        });
      };
      continue;
    }
    if (
      [
        "approval_conflict",
        "approval_decline",
        "approval_root",
        "approval_offer_command",
        "approval_offer_file",
        "approval_offer_file_side_effect",
        "approval_offer_file_side_effect_hold",
        "approval_expanded_command",
        "approval_expanded_file",
        "approval_before_start_reply",
      ].includes(mode)
    ) {
      const pending = {
        id: 42,
        method: "item/commandExecution/requestApproval",
        params: {
          threadId,
          turnId,
          itemId: "item",
          startedAtMs: 1,
          command: "fixture",
          cwd: process.cwd(),
          kind: "command",
          availableDecisions:
            mode === "approval_offer_command" ||
            mode === "approval_expanded_command"
              ? ["accept", "decline", "cancel"]
              : ["decline"],
          ...(mode === "approval_expanded_command"
            ? { additionalPermissions: { network: { enabled: true } } }
            : {}),
        },
      };
      if (mode !== "approval_before_start_reply")
        send(
          mode === "approval_offer_file" ||
            mode === "approval_offer_file_side_effect" ||
            mode === "approval_offer_file_side_effect_hold" ||
            mode === "approval_expanded_file"
            ? {
                ...approval,
                params: {
                  ...approval.params,
                  threadId,
                  turnId,
                  ...(mode === "approval_offer_file"
                    ? { availableDecisions: ["accept", "decline", "cancel"] }
                    : {}),
                  ...(mode === "approval_expanded_file"
                    ? {
                        grantRoot: "/tmp/outside-workspace",
                        availableDecisions: ["accept", "decline", "cancel"],
                      }
                    : {}),
                },
              }
            : pending,
        );
      if (mode === "approval_root")
        send({
          method: "turn/completed",
          params: {
            threadId,
            turn: { id: turnId, rootTurnId: "previous", status: "completed" },
          },
        });
      if (mode === "approval_conflict") send(approval);
      continue;
    }
    const complete = () => {
      send({
        method: "item/completed",
        params: {
          threadId,
          turnId,
          item: { type: "agentMessage", text: "OK" },
        },
      });
      send({
        method: "turn/completed",
        params: {
          threadId,
          turn: {
            id: turnId,
            status: "completed",
            ...(mode === "terminal_tool"
              ? { items: [{ type: "commandExecution" }] }
              : {}),
          },
        },
      });
    };
    if (mode === "concurrent") setTimeout(complete, 50);
    else complete();
  } else if (method === "turn/interrupt") {
    send({ id, result: {} });
    send({
      method: "turn/completed",
      params: {
        threadId: params.threadId,
        turn: { id: params.turnId, status: "interrupted" },
      },
    });
  } else if (method === "thread/unsubscribe") {
    send({ id, result: { status: "unsubscribed" } });
  } else if (method === "thread/list") {
    const [threadId] = params.includedThreadIds;
    if (
      params.includedThreadIds.length !== 1 ||
      params.sourceKinds?.length !== 1 ||
      params.sourceKinds[0] !== "appServer" ||
      params.currentAccountOnly !== true ||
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
    if (threadId === "relative") thread.cwd = ".";
    send({
      id,
      result: {
        data: threadId === "ephemeral" ? [] : [thread],
        nextCursor: threadId === "more" ? "next" : null,
      },
    });
  } else if (method === "model/list") {
    finishTool?.();
    finishTool = undefined;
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
