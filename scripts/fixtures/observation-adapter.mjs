#!/usr/bin/env node
import { referenceInput } from "./native-context.mjs";
// Deterministic, synthetic stdio notifications, no credentials, tools or network.
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { revisionAdapter } from "./paired-revision-adapter.mjs";
import { paymentAdapter } from "./payment-adapter.mjs";
import { projectAdapter } from "./project-adapter.mjs";
import { interventionAdapter } from "./intervention-adapter.mjs";
const output = (frame) => process.stdout.write(JSON.stringify(frame) + "\n");
const notify = (method, params) => output({ method, params });
const revision =
  process.env.CORAX_SMOKE_CASE === "paired-revise"
    ? revisionAdapter(output, notify)
    : undefined;
const delegation = process.env.CORAX_SMOKE_CASE === "delegation-fixture";
const intervention =
  delegation || process.env.CORAX_SMOKE_CASE === "intervention"
    ? interventionAdapter(notify, delegation)
    : undefined;
const payment =
  process.env.CORAX_SMOKE_CASE === "payment"
    ? paymentAdapter(notify, process.env.CORAX_PAYMENT_LEG)
    : undefined;
const project =
  process.env.CORAX_SMOKE_CASE === "projects"
    ? projectAdapter(process.env.CORAX_PROJECT_LEG, notify)
    : undefined;
const start = (id, parentThreadId = "main") => {
  notify("thread/started", {
    thread: {
      id,
      parentThreadId,
      cwd: process.cwd(),
      model: "fixture",
      source: {
        subAgent: {
          thread_spawn: { parent_thread_id: parentThreadId, depth: 1 },
        },
      },
    },
  });
  if (id === "alpha")
    notify("turn/started", {
      threadId: id,
      turn: { id: "late-alpha", rootTurnId: "prior-root" },
    });
  notify("turn/started", {
    threadId: id,
    turn: { id: "t-" + id, rootTurnId: "t-main" },
  });
  if (id === "beta")
    notify("turn/completed", {
      threadId: id,
      turn: { id: "t-beta", rootTurnId: "prior-root", status: "completed" },
    });
};
const finish = (id) =>
  notify("turn/completed", {
    threadId: id,
    turn: { id: "t-" + id, rootTurnId: "t-main", status: "completed" },
  });
async function stream() {
  await delay(400);
  start("alpha");
  start("beta");
  start("unknown", "missing");
  notify("item/agentMessage/delta", {
    threadId: "main",
    turnId: "t-main",
    itemId: "i",
    delta: "I started ten assistants.",
  });
  await delay(1500);
  const ids = ["main", "alpha", "beta"];
  for (let n = 1; n <= 100; n++) {
    for (const [i, threadId] of ids.entries()) {
      const turnId = "t-" + threadId;
      if (n === 51) {
        notify("thread/compacted", { threadId, turnId });
        await delay(150);
      }
      notify("thread/tokenUsage/updated", {
        threadId,
        turnId,
        tokenUsage: {
          last: { inputTokens: n + i * 100 },
          total: { totalTokens: n + 500 * (i + 1) },
          modelContextWindow: 400 * (i + 1),
        },
      });
      await delay(150);
    }
  }
  await delay(800);
  for (let i = 0; i < 50; i++) {
    start("job" + i);
    await delay(150);
    finish("job" + i);
    await delay(150);
  }
  await delay(600);
  finish("alpha");
  finish("beta");
  // Reuse the same native thread without another thread/started. Replay the
  // old start and completion around it; neither may change the new instance.
  const next = { threadId: "alpha", turnId: "t-next" };
  notify("turn/started", { threadId: "alpha", turnId: "t-alpha" });
  notify("turn/started", next);
  finish("alpha");
  notify("thread/compacted", next);
  notify("thread/tokenUsage/updated", {
    ...next,
    tokenUsage: {
      last: { inputTokens: 20 },
      total: { totalTokens: 80 },
      modelContextWindow: 200,
    },
  });
  notify("turn/completed", {
    threadId: "alpha",
    turn: { id: "t-next", status: "completed" },
  });
  finish("main");
}
async function continuity() {
  const plan = { threadId: "main", turnId: "t-main", itemId: "continuity" };
  notify("item/started", {
    ...plan,
    item: { type: "plan", id: plan.itemId, text: "" },
  });
  for (const delta of ["ALPHA。", "BRAVO。", "CHARLIE。", "DELTA。", "ECHO"]) {
    // Leave time to observe the repaired text and disconnect before the next delta.
    await delay(delta === "DELTA。" ? 3500 : 600);
    notify("item/plan/delta", { ...plan, delta });
  }
  await delay(400);
  notify("item/completed", {
    ...plan,
    item: {
      type: "plan",
      id: plan.itemId,
      text: "ALPHA。BRAVO。CHARLIE。DELTA。ECHO",
    },
  });
  finish("main");
}
const recovering = process.env.CORAX_SMOKE_CASE === "continuity";
const matchesMode = (params, mode) =>
  params.collaborationMode?.mode === mode &&
  params.collaborationMode?.settings?.model === "fixture" &&
  params.collaborationMode?.settings?.developer_instructions === null &&
  params.sandboxPolicy?.type ===
    (mode === "plan" ? "readOnly" : "workspaceWrite") &&
  params.sandboxPolicy.networkAccess === false &&
  params.approvalsReviewer === "user" &&
  params.approvalPolicy === (mode === "plan" ? "never" : "on-request");
let started = false;
let step = 0;
async function followUp(turnId, delta) {
  await delay(150);
  notify("item/agentMessage/delta", {
    threadId: "main",
    turnId,
    itemId: "follow",
    delta,
  });
  if (turnId === "t-third") {
    if (recovering) {
      // Synthetic receipts only. Neither tool runs in this fixture.
      const route = { threadId: "main", turnId };
      const command = {
        type: "commandExecution",
        id: "fixture-check",
        command: "printf F1_RECEIPT",
      };
      notify("item/started", {
        ...route,
        item: { ...command, status: "inProgress" },
      });
      notify("item/completed", {
        ...route,
        item: { ...command, status: "completed", exitCode: 0 },
      });
      notify("item/completed", {
        ...route,
        item: {
          type: "fileChange",
          id: "fixture-refusal",
          status: "declined",
          changes: [{ path: "skipped.js", kind: { type: "update" } }],
        },
      });
      // Cross two history page boundaries without adding turns or messages.
      for (let n = 1; n <= 520; n++) {
        notify("thread/tokenUsage/updated", {
          ...route,
          tokenUsage: {
            last: { inputTokens: n },
            total: { totalTokens: 1000 + n },
            modelContextWindow: 4096,
          },
        });
        if (n % 20 === 0) await delay(15);
      }
    }
    await delay(150);
    notify("turn/completed", {
      threadId: "main",
      turn: { id: turnId, status: "completed" },
    });
  }
}
const input = createInterface({ input: process.stdin });
input.on("close", () => process.exit(0));
input.on("line", (line) => {
  const { method, id, params, result } = JSON.parse(line);
  if (!Number.isSafeInteger(id)) return;
  const reply = (result) => output({ id, result });
  if (method === "initialize") reply({ userAgent: "synthetic/0.177.4" });
  else if (method === "collaborationMode/list")
    reply({ data: [{ mode: "plan" }, { mode: "default" }] });
  else if (method === "model/list")
    reply({
      data: [
        {
          model: "fixture",
          displayName: "fixture",
          isDefault: true,
          supportedReasoningEfforts: [],
        },
        ...(project ||
        intervention ||
        payment ||
        process.env.CORAX_SMOKE_CASE === "payment-replay"
          ? [
              {
                model: "fixture-next",
                displayName: "fixture-next",
                isDefault: false,
                supportedReasoningEfforts: [],
              },
            ]
          : []),
      ],
    });
  else if (revision) revision(method, id, params, result, reply);
  else if (process.env.CORAX_SMOKE_CASE?.startsWith("paired-")) {
    const threadId = "pair-native",
      turnId = "pair-followup";
    if (
      process.env.CORAX_SMOKE_CASE === "paired-followup" &&
      step === 0 &&
      method === "thread/start" &&
      params.ephemeral === true &&
      params.cwd === process.cwd() &&
      params.approvalPolicy === "on-request" &&
      params.sandbox === "read-only"
    ) {
      step++;
      reply({
        thread: {
          id: threadId,
          cwd: process.cwd(),
          source: "vscode",
          ephemeral: true,
          turns: [],
        },
        model: "fixture",
        cwd: process.cwd(),
        sandbox: { type: "readOnly" },
        approvalPolicy: "on-request",
      });
    } else if (
      step === 1 &&
      method === "turn/start" &&
      params.model === "fixture" &&
      params.threadId === threadId &&
      params.sandboxPolicy?.type === "readOnly" &&
      params.sandboxPolicy.networkAccess === false &&
      params.approvalsReviewer === "user" &&
      params.approvalPolicy === "untrusted" &&
      params.collaborationMode === undefined &&
      Array.isArray(params.input) &&
      params.input.length === 1 &&
      params.input[0]?.type === "text" &&
      typeof params.input[0].text === "string" &&
      createHash("sha256").update(referenceInput(params)).digest("hex") ===
        process.env.CORAX_PAIR_PROMPT
    ) {
      step++;
      reply({ turn: { id: turnId } });
      void delay(150).then(() => {
        notify("item/agentMessage/delta", {
          threadId,
          turnId,
          itemId: "pair-answer",
          delta: "同组复核：并发回调还需原子去重。",
        });
        notify("turn/completed", {
          threadId,
          turn: { id: turnId, status: "completed" },
        });
      });
    } else
      output({
        id,
        error: { code: -32601, message: "unexpected paired request" },
      });
  } else if (intervention) {
    if (!intervention(method, params, reply))
      output({
        id,
        error: { code: -32601, message: "unexpected intervention request" },
      });
  } else if (process.env.CORAX_SMOKE_CASE === "payment-replay") {
    notify("coraxProbe/request", { method });
    output({
      id,
      error: { code: -32601, message: "unsupported replay request" },
    });
  } else if (payment) {
    if (!payment(method, params, reply))
      output({
        id,
        error: { code: -32601, message: "unsupported payment request" },
      });
  } else if (project) {
    if (!project(method, params, reply))
      output({
        id,
        error: { code: -32601, message: "unsupported project request" },
      });
  } else if (
    method === "thread/start" &&
    (recovering || process.env.CORAX_SMOKE_CASE === "observation"
      ? params.ephemeral === false &&
        params.threadSource === "user" &&
        params.cwd === process.cwd() &&
        params.approvalPolicy === "on-request"
      : params.ephemeral === true) &&
    params.sandbox === "read-only"
  )
    reply({
      thread: {
        id: "main",
        cwd: process.cwd(),
        source: "vscode",
        ephemeral: params.ephemeral,
        turns: [],
      },
      model: "fixture",
      cwd: process.cwd(),
      sandbox: { type: "readOnly" },
      approvalPolicy: "on-request",
    });
  else if (method === "thread/list") reply({ data: [], nextCursor: null });
  else if (process.env.CORAX_SMOKE_CASE === "diagram") {
    if (
      !started &&
      step === 0 &&
      method === "turn/start" &&
      params.threadId === "main" &&
      params.input?.[0]?.text?.endsWith("CORAX_PREVIOUS_F2")
    ) {
      step = 1;
      const turnId = "t-previous";
      reply({ turn: { id: turnId } });
      // Synthetic receipt only. The fixture never runs a command.
      void delay(150).then(() => {
        notify("item/completed", {
          threadId: "main",
          turnId,
          item: {
            type: "commandExecution",
            id: "previous-test",
            command: "node --test previous.test.js",
            status: "completed",
            exitCode: 0,
          },
        });
        notify("turn/completed", {
          threadId: "main",
          turn: { id: turnId, status: "completed" },
        });
      });
      return;
    }
    if (
      started ||
      step !== 1 ||
      method !== "turn/start" ||
      params.threadId !== "main" ||
      !params.input?.[0]?.text?.endsWith("CORAX_VIEW_F2")
    )
      return output({ id, error: { code: -32601, message: "unsupported" } });
    started = true;
    reply({ turn: { id: "t-third" } });
    void followUp("t-third", "请核对支付回调。");
  } else if (
    method === "turn/start" &&
    params.threadId === "main" &&
    !started &&
    (!recovering ||
      (matchesMode(params, "plan") &&
        !params.input?.[0]?.text?.includes("/plan"))) &&
    params.input?.[0]?.text?.includes(
      recovering ? "CORAX_RECOVER_F1" : "CORAX_OBSERVE_F3",
    )
  ) {
    started = true;
    reply({ turn: { id: "t-main" } });
    if (recovering) void continuity();
    else void stream();
  } else if (
    recovering &&
    started &&
    method === "turn/start" &&
    params.threadId === "main" &&
    step === 0 &&
    matchesMode(params, "default") &&
    params.input?.[0]?.text?.includes("CORAX_STOP_F1")
  ) {
    step = 1;
    reply({ turn: { id: "t-second" } });
    void followUp("t-second", "正在处理回调。");
  } else if (
    recovering &&
    step === 1 &&
    method === "turn/interrupt" &&
    params.threadId === "main" &&
    params.turnId === "t-second"
  ) {
    step = 2;
    reply({});
    void delay(900).then(() => {
      step = 3;
      notify("turn/completed", {
        threadId: "main",
        turn: { id: "t-second", status: "interrupted" },
      });
    });
  } else if (
    recovering &&
    step === 3 &&
    method === "turn/start" &&
    params.threadId === "main" &&
    params.collaborationMode === undefined &&
    params.sandboxPolicy?.type === "readOnly" &&
    params.sandboxPolicy.networkAccess === false &&
    params.approvalsReviewer === "user" &&
    params.approvalPolicy === "untrusted" &&
    referenceInput(params)?.includes("重复回调不得重复记账")
  ) {
    step = 4;
    reply({ turn: { id: "t-third" } });
    void followUp("t-third", "已记录幂等约束。");
  } else if (
    recovering &&
    step === 4 &&
    method === "thread/compact/start" &&
    params.threadId === "main" &&
    Object.keys(params).length === 1
  ) {
    step = 5;
    const threadId = "main",
      turnId = "t-compact";
    const event = {
      threadId,
      turnId,
      item: { type: "contextCompaction", id: "compact-one" },
    };
    notify("turn/started", {
      threadId,
      turn: { id: turnId, status: "inProgress" },
    });
    reply({});
    notify("item/started", event);
    void delay(900).then(() => {
      notify("item/completed", event);
      notify("turn/completed", {
        threadId,
        turn: { id: turnId, status: "completed" },
      });
    });
  } else
    output({
      id,
      error: { code: -32601, message: "unsupported probe request" },
    });
});
