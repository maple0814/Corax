import { isDeepStrictEqual } from "node:util";

const model = "fixture-next";
function fixedSteps(delegation) {
  return ["guard", "notify"].map((stepId, index) => {
    const marker = index ? "BETA" : "ALPHA";
    return {
      stepId,
      title: stepId,
      description: delegation
        ? `Return exactly ${marker} as the summary. No tools or files.`
        : "只核对本次步骤",
      dependsOn: [],
      executorProfileId: "codex",
      allowedCapabilities: ["read"],
      workspaceScope: [],
      expectedArtifacts: [],
      timeout: delegation ? 120 : 60,
      retryPolicy: { maxRetries: delegation && index ? 0 : 1 },
      acceptanceCriteria: [
        delegation ? `Summary equals ${marker}` : "给出独立核对结果",
      ],
    };
  });
}

// The two original workers cannot finish until the UI interrupts guard.
// A response on a different thread or an extra interrupt cannot unlock them.
export function interventionAdapter(notify, delegation = false) {
  const steps = fixedSteps(delegation);
  const threads = new Map();
  const bindings = new Map();
  let interrupted = false;
  let steered = false;
  const complete = (turnId, payload) => {
    const threadId = bindings.get(turnId);
    if (payload) {
      const text = JSON.stringify(payload);
      if (turnId === "planner")
        notify("item/agentMessage/delta", {
          threadId,
          turnId,
          itemId: turnId,
          delta: text,
        });
      else
        notify("item/completed", {
          threadId,
          turnId,
          item: { type: "agentMessage", id: turnId, text },
        });
    }
    notify("turn/completed", {
      threadId,
      turn: { id: turnId, status: payload ? "completed" : "interrupted" },
    });
  };
  return (method, params, reply) => {
    const { threadId, cwd, approvalPolicy } = params;
    if (method === "thread/start") {
      const worker = threads.size !== 0;
      if (
        threads.size >= 5 ||
        (worker
          ? params.ephemeral !== true
          : params.ephemeral !== false || params.threadSource !== "user") ||
        params.sandbox !== "read-only" ||
        (worker
          ? approvalPolicy !== "never" ||
            params.model !== model ||
            cwd === process.cwd()
          : approvalPolicy !== "on-request" || cwd !== process.cwd())
      )
        return false;
      const id = worker ? `worker-${threads.size}` : "main";
      threads.set(id, undefined);
      reply({
        thread: {
          id,
          cwd,
          ephemeral: params.ephemeral,
          source: "vscode",
          turns: [],
        },
        cwd,
        sandbox: { type: "readOnly" },
        approvalPolicy,
        model: worker ? model : "fixture",
      });
      return true;
    }
    if (!threads.has(threadId)) return false;
    if (
      !delegation &&
      method === "turn/steer" &&
      !interrupted &&
      !steered &&
      bindings.has("notify-1") &&
      threadId === bindings.get("guard-1") &&
      params.expectedTurnId === "guard-1" &&
      params.input?.length === 1 &&
      params.input[0].type === "text" &&
      params.input[0].text.endsWith('"CHECK_ONLY_GUARD"')
    ) {
      steered = true;
      reply({ turnId: "guard-1" });
      return true;
    }
    if (method === "thread/unsubscribe" && threadId !== "main") {
      reply({});
      return true;
    }
    if (
      method === "turn/interrupt" &&
      !interrupted &&
      params.turnId === "guard-1" &&
      threadId === bindings.get("guard-1") &&
      bindings.has("notify-1")
    ) {
      interrupted = true;
      reply({});
      complete("guard-1");
      return true;
    }
    const prompt = params.input?.[0]?.text;
    if (
      method !== "turn/start" ||
      threads.get(threadId) ||
      params.model !== model ||
      params.input?.length !== 1 ||
      typeof prompt !== "string"
    )
      return false;
    let key;
    if (
      threadId === "main" &&
      prompt.startsWith("You are the read-only Corax planner.") &&
      (delegation
        ? prompt.includes("/corax orchestrate Return this exact proposed JSON")
        : prompt.endsWith("/corax orchestrate CORAX_TWO_CHECKS"))
    )
      key = "planner";
    else if (
      threadId !== "main" &&
      bindings.has("planner") &&
      prompt.startsWith(
        "Complete ONLY this approved step. No tools, no direct changes.",
      )
    ) {
      let data;
      try {
        data = JSON.parse(prompt.slice(prompt.indexOf("\n") + 1));
      } catch {
        return false;
      }
      const found = steps.find((step) =>
        isDeepStrictEqual(data, { step, files: [] }),
      );
      if (!found) return false;
      key = found.stepId + (interrupted ? "-2" : "-1");
      if (key === "notify-2") return false;
    } else if (
      threadId !== "main" &&
      bindings.has("guard-2") &&
      prompt.startsWith(
        "Review the execution evidence as the original planner.",
      ) &&
      (!steered ||
        (prompt.includes('"steeringByAttempt":{"1":"accepted"}') &&
          !prompt.includes("CHECK_ONLY_GUARD"))) &&
      prompt.includes('"status":"completed"')
    )
      key = "assessment";
    if (!key || bindings.has(key)) return false;
    threads.set(threadId, key);
    bindings.set(key, threadId);
    reply({ turn: { id: key } });
    if (delegation) {
      // Distinct readings, two samples for notify and no reading for the stopped attempt.
      const usage = (turnId, n) =>
        notify("thread/tokenUsage/updated", {
          threadId: bindings.get(turnId),
          turnId,
          tokenUsage: {
            last: { inputTokens: n },
            total: { totalTokens: n + 812 },
            modelContextWindow: 4096,
          },
        });
      setTimeout(() => {
        if (key === "planner") {
          usage(key, 601);
          complete(key, {
            summary: "Two independent read-only markers",
            risks: [],
            steps,
          });
        } else if (key === "notify-1") usage(key, 1080);
        else if (key === "guard-2") {
          usage("notify-1", 1201);
          usage(key, 2008);
          complete("notify-1", { summary: "BETA", files: [] });
          complete(key, { summary: "ALPHA", files: [] });
        } else if (key === "assessment") {
          usage(key, 3050);
          complete(key, { result: "evidence_only", summary: "ALPHA and BETA" });
        }
      }, 100);
      return true;
    }
    if (key === "planner")
      complete(key, { summary: "并行核对", risks: [], steps });
    if (key === "guard-2") {
      const result = { summary: "核对完成", files: [] };
      complete("notify-1", result);
      complete(key, result);
    }
    if (key === "assessment")
      complete(key, {
        result: "evidence_only",
        summary: "已核对两项记录，未执行测试。",
      });
    return true;
  };
}
