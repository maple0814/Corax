import { record, type PlanDraft } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { isNativeId } from "./native-history.js";
import type { CodexNotification, CodexServerRequest } from "./rpc.js";

const tool = "corax_propose_analysis";
const receipt = "Proposal received for review. Not approved or executed.";
export const analysisGuidance = `You are the read-only Corax planner. Call ${tool} exactly once to propose one independent text-only analysis. Do not access files, execute the task, or call any other tool. The tool only acknowledges receipt for user review. Never claim execution or approval. After that response finish the turn.`;
export function analysisToolSpec() {
  return {
    name: tool,
    description:
      "Propose one text-only analysis for independent review. No files, execution or approval.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        task: { type: "string" },
        check: { type: "string" },
      },
      required: ["title", "task", "check"],
      additionalProperties: false,
    },
  };
}

function text(value: unknown, limit: number): value is string {
  return (
    typeof value === "string" &&
    !!value.trim() &&
    value.length <= limit &&
    !/[\p{Cc}\p{Cs}\p{Bidi_Control}]|\[(REDACTED|TRUNCATED)\]/u.test(value) &&
    redactSensitiveText(value) === value
  );
}
function message(item: Record<string, unknown>) {
  return (
    typeof item.type === "string" &&
    ["userMessage", "agentMessage", "reasoning"].includes(item.type)
  );
}
function proposal(raw: unknown): PlanDraft | undefined {
  if (
    !record(raw) ||
    Object.keys(raw).length !== 3 ||
    !text(raw.title, 160) ||
    !text(raw.task, 1024) ||
    !text(raw.check, 256)
  )
    return;
  return {
    summary: raw.title,
    risks: [],
    steps: [
      {
        stepId: "analysis",
        title: raw.title,
        description: raw.task,
        executorProfileId: "codex",
        allowedCapabilities: ["read"],
        workspaceScope: [],
        expectedArtifacts: [],
        dependsOn: [],
        acceptanceCriteria: [raw.check],
        timeout: 120,
        retryPolicy: { maxRetries: 0 },
      },
    ],
  };
}

// A tool reply only acknowledges receipt. No dispatch, review, file or model
// selection is available here. The planner consumes it once at turn end.
export class AnalysisProposal {
  private stage: "empty" | "started" | "answered" | "confirmed" | "invalid" =
    "empty";
  private call?: { id: string; turn: string; draft: PlanDraft };
  constructor(
    private readonly thread: string,
    private readonly current: (turn: string) => boolean,
  ) {}
  invalidate() {
    this.stage = "invalid";
    this.call = undefined;
  }
  private matches(item: Record<string, unknown>, id: unknown, turn: unknown) {
    return (
      this.call &&
      this.call.turn === turn &&
      this.current(this.call.turn) &&
      this.call.id === id &&
      item.tool === tool &&
      item.namespace == null &&
      JSON.stringify(proposal(item.arguments)) ===
        JSON.stringify(this.call.draft)
    );
  }
  private received(item: Record<string, unknown>, turn: string) {
    const output = item.contentItems;
    return (
      item.type === "dynamicToolCall" &&
      item.status === "completed" &&
      item.success === true &&
      this.matches(item, item.id, turn) &&
      Array.isArray(output) &&
      output.length === 1 &&
      record(output[0]) &&
      Object.keys(output[0]).length === 2 &&
      output[0].type === "inputText" &&
      output[0].text === receipt
    );
  }
  observe({ method, params }: CodexNotification, active?: string) {
    if (!active || params.threadId !== this.thread) return;
    if (method === "turn/completed") {
      const turn = params.turn;
      if (params.turnId !== active && (!record(turn) || turn.id !== active))
        return;
      if (
        !record(turn) ||
        turn.id !== active ||
        turn.status !== "completed" ||
        (params.turnId !== undefined && params.turnId !== active) ||
        this.stage !== "confirmed"
      )
        return this.invalidate();
      if (turn.items !== undefined) {
        if (!Array.isArray(turn.items)) return this.invalidate();
        let seen = false;
        for (const item of turn.items) {
          if (!record(item)) return this.invalidate();
          if (message(item)) continue;
          if (seen || !this.received(item, active)) return this.invalidate();
          seen = true;
        }
      }
      return;
    }
    if (
      (method !== "item/started" && method !== "item/completed") ||
      params.turnId !== active
    )
      return;
    const item = params.item;
    if (!record(item)) return this.invalidate();
    if (message(item)) return;
    if (
      item.type !== "dynamicToolCall" ||
      !isNativeId(item.id) ||
      (params.itemId !== undefined && params.itemId !== item.id)
    )
      return this.invalidate();
    if (
      method === "item/started" &&
      this.stage === "empty" &&
      item.status === "inProgress" &&
      item.tool === tool &&
      item.namespace == null &&
      item.success == null &&
      item.contentItems == null &&
      this.current(active)
    ) {
      const draft = proposal(item.arguments);
      if (!draft) return this.invalidate();
      this.call = { id: item.id, turn: active, draft };
      this.stage = "started";
      return;
    }
    if (
      method === "item/completed" &&
      this.stage === "answered" &&
      this.received(item, active)
    ) {
      this.stage = "confirmed";
      return;
    }
    this.invalidate();
  }
  reply({ method, params }: CodexServerRequest, active?: string) {
    if (
      method !== "item/tool/call" ||
      this.stage !== "started" ||
      !active ||
      params.threadId !== this.thread ||
      params.turnId !== active ||
      !Object.keys(params).every((k) =>
        [
          "threadId",
          "turnId",
          "callId",
          "tool",
          "arguments",
          "namespace",
          "supportedResultFormat",
        ].includes(k),
      ) ||
      (params.supportedResultFormat != null &&
        params.supportedResultFormat !== "structuredContent") ||
      !this.matches(params, params.callId, active)
    )
      return this.invalidate();
    this.stage = "answered";
    return {
      success: true,
      contentItems: [{ type: "inputText", text: receipt }],
    };
  }
  finish(turn?: string) {
    if (
      this.stage === "confirmed" &&
      this.call &&
      this.call.turn === turn &&
      this.current(turn)
    )
      return this.call.draft;
  }
}
