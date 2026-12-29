import { createHash } from "node:crypto";
import {
  referencePrompt,
  type ContextReferences,
} from "../../apps/runner/src/context/turn-input.js";
import { supportsAdditionalContext } from "../../apps/runner/src/codex/additional-context.js";
import { record } from "@corax/protocol";
import type {
  CodexAppServer,
  CodexNotification,
} from "../../apps/runner/src/codex/app-server.js";
import {
  prefix,
  separator,
  standaloneRequest,
} from "../../apps/runner/src/security/history-visibility.js";
import {
  ColdFailure,
  coldModels,
  modelFor,
  type ColdCounts,
  type ColdReason,
  type ColdScenario,
  type ColdStage,
} from "./local-cold-contract.js";
import { matchesRoundtrip } from "./local-cold-roundtrip.js";
import { workflowHeader, workflowQuestions } from "./workflow-cold-request.js";

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
// Pin the complete read-only instructions and coordinate-only policy. Only the
// explicitly selected model may appear in the advertised Codex profile.
const plannerDigest =
  "1e0fa4b6b54fb2fdf9c5f92a8cb4a160c52f1d53adc9a1307c32eb7366c7dc50";
export function observeLocalCold(
  codex: CodexAppServer,
  stage: ColdStage,
  fail: (reason: ColdReason) => void,
  scenario: ColdScenario = "marker",
  expectedDigest?: string,
  f1Model: (typeof coldModels)[number] = coldModels[0],
  allowsTool?: (item: unknown) => boolean,
) {
  const f1 = scenario === "f1";
  const sequence = f1 ? (expectedDigest?.split(":") ?? []) : [];
  const maxTurns = f1 ? sequence.length : stage === "reopen" ? 0 : 1;
  const counts: ColdCounts = {
    ...(f1 ? { interrupts: 0, interrupted: 0 } : {}),
    requests: 0,
    threads: 0,
    turns: 0,
    history: 0,
    inputs: 0,
    echoes: 0,
    markerInputs: 0,
    priorAnswerInputs: 0,
    completed: 0,
    carrier: null,
    markerDigest: null,
    inputTurn: null,
    model: null,
  };
  let carrierId: string | undefined,
    turnId: string | undefined,
    acceptedTurn: string | undefined,
    promptDigest: string | undefined;
  const allowed = new Set([
    "initialize",
    "collaborationMode/list",
    "model/list",
    "thread/start",
    "turn/start",
    "thread/unsubscribe",
  ]);
  const textOnly = (v: unknown) =>
    record(v) &&
    ["userMessage", "agentMessage", "reasoning", "plan"].some(
      (t) => t === v.type,
    );
  const invalid = (reason: ColdReason): never => {
    fail(reason);
    throw new ColdFailure(reason);
  };
  function requestMethod(value: unknown) {
    if (
      !record(value) ||
      value.version !== 1 ||
      typeof value.method !== "string"
    )
      return invalid("protocol");
    const method = value.method;
    counts.requests++;
    if (["thread/list", "thread/read", "thread/resume"].includes(method)) {
      counts.history++;
      return invalid("native_history");
    }
    if (f1 && method === "turn/interrupt") {
      if (
        stage !== "seed" ||
        counts.turns !== 2 ||
        counts.interrupts !== 0 ||
        counts.completed !== 1 ||
        !turnId ||
        turnId !== acceptedTurn
      )
        return invalid("unexpected_rpc");
      counts.interrupts = 1;
      return;
    }
    if (!allowed.has(method)) return invalid("unexpected_rpc");
    if (
      method === "thread/start" &&
      (++counts.threads > 1 || stage === "reopen")
    )
      return invalid("unexpected_rpc");
    if (
      method === "turn/start" &&
      (++counts.turns > maxTurns ||
        counts.inputs !== counts.turns ||
        stage === "reopen")
    )
      return invalid("unexpected_rpc");
  }
  function workflowInput(text: string, model?: string) {
    if (model !== coldModels[stage === "seed" ? 0 : 1]) return invalid("input");
    if (stage === "seed") {
      const marker = "\nProfiles: ";
      const boundary = text.indexOf(marker);
      const profiles = [
        { id: "codex", model, capabilities: ["read", "create"] },
        { id: "checksum", model: "sha256", capabilities: ["read"] },
      ];
      if (
        boundary < 0 ||
        digest(text.slice(0, boundary)) !== plannerDigest ||
        text.slice(boundary) !==
          marker +
            JSON.stringify(profiles) +
            "\n" +
            prefix +
            JSON.stringify({ workspace: "workspace" }) +
            separator +
            workflowQuestions[0]
      )
        return invalid("input");
      return;
    }
    if (standaloneRequest(text) !== workflowQuestions[1])
      return invalid("input");
    const ref: unknown = JSON.parse(
      text.slice(prefix.length, text.indexOf(separator, prefix.length)),
    );
    const start = `User: ${workflowQuestions[0]}${workflowHeader}`;
    if (
      !record(ref) ||
      Object.keys(ref).length !== 2 ||
      ref.workspace !== "workspace" ||
      typeof ref.history !== "string" ||
      !ref.history.startsWith(start)
    )
      return invalid("input");
    const facts = ref.history.slice(start.length);
    if (!facts || facts.includes("\n") || digest(facts) !== expectedDigest)
      return invalid("input");
    counts.workflowDigest = digest(facts);
  }
  function input(
    thread: string,
    request: string,
    selectedModel?: string,
    references?: ContextReferences,
  ) {
    const text = referencePrompt(request, references ?? {});
    if (
      stage === "reopen" ||
      counts.inputs >= maxTurns ||
      (carrierId && carrierId !== thread)
    )
      return invalid("input");
    if (f1) {
      if (
        counts.inputs !== counts.completed + (counts.interrupted ?? 0) ||
        counts.echoes !== counts.inputs ||
        selectedModel !== f1Model ||
        !matchesRoundtrip(text, sequence[counts.inputs])
      )
        return invalid("input");
      turnId = undefined;
      acceptedTurn = undefined;
    }
    carrierId = thread;
    counts.carrier = digest(thread);
    counts.inputs++;
    promptDigest = digest(
      supportsAdditionalContext(codex.identity?.version) ? request : text,
    );
    if (f1) return;
    if (scenario === "workflow") return workflowInput(text, selectedModel);
    const markers = [...new Set(text.match(/COLD_[a-f0-9]{32}/g))];
    if (scenario === "roundtrip") {
      if (
        selectedModel !== modelFor(stage) ||
        !matchesRoundtrip(text, expectedDigest) ||
        markers.length !== (stage === "seed" ? 1 : 2)
      )
        return invalid("input");
      counts.markerInputs++;
      counts.markerDigest = digest(markers[0]);
      if (stage !== "seed") counts.priorAnswerInputs++;
      return;
    }
    if (markers.length !== 1) return invalid("input");
    counts.markerInputs++;
    counts.markerDigest = digest(markers[0]);
    if (stage === "resume") {
      const request = standaloneRequest(text);
      if (!request || request.includes(markers[0])) return invalid("input");
      const reference: unknown = JSON.parse(
        text.slice(prefix.length, text.indexOf(separator, prefix.length)),
      );
      if (
        !record(reference) ||
        typeof reference.history !== "string" ||
        !reference.history.includes(markers[0]) ||
        !/(?:^|\n)Assistant: RECORDED(?:\n|$)/.test(reference.history)
      )
        return invalid("input");
      counts.priorAnswerInputs++;
    }
  }
  function notification({ method, params: p }: CodexNotification) {
    if (
      [
        "turn/started",
        "turn/completed",
        "item/started",
        "item/completed",
      ].includes(method) &&
      p.threadId !== carrierId
    )
      return fail("protocol");
    if (method === "turn/started") {
      if (
        !record(p.turn) ||
        typeof p.turn.id !== "string" ||
        turnId ||
        (acceptedTurn && p.turn.id !== acceptedTurn)
      )
        return fail("protocol");
      turnId = p.turn.id;
      counts.inputTurn = digest(turnId);
    }
    if (method === "turn/completed") {
      const interrupt = f1 && stage === "seed" && counts.turns === 2;
      if (
        !record(p.turn) ||
        p.turn.id !== turnId ||
        p.turn.status !== (interrupt ? "interrupted" : "completed") ||
        (interrupt && (counts.interrupts !== 1 || counts.interrupted !== 0)) ||
        (f1 && stage === "resume")
      )
        return fail("native_failure");
      if (
        p.turn.items !== undefined &&
        (!Array.isArray(p.turn.items) ||
          !p.turn.items.every((i) => textOnly(i) || allowsTool?.(i)))
      )
        return fail("tool");
      if (interrupt) counts.interrupted = 1;
      else counts.completed++;
    }
    if (method !== "item/started" && method !== "item/completed") return;
    if (p.turnId !== turnId) return fail("protocol");
    if (!textOnly(p.item) && allowsTool?.(p.item)) return;
    if (!textOnly(p.item) || !record(p.item)) return fail("tool");
    if (method !== "item/started" || p.item.type !== "userMessage") return;
    const content = p.item.content;
    if (
      !Array.isArray(content) ||
      !content.length ||
      !content.every(
        (c) => record(c) && c.type === "text" && typeof c.text === "string",
      )
    )
      return fail("input");
    if (digest(content.map((c) => c.text).join("")) !== promptDigest)
      return fail("input");
    counts.echoes++;
  }
  const request = () => fail("tool");
  codex.on("requestMethod", requestMethod);
  codex.on("notification", notification);
  codex.on("request", request);
  return {
    input,
    accept(thread: string, turn: string) {
      if (thread !== carrierId || (turnId && turn !== turnId))
        return invalid("protocol");
      acceptedTurn = turn;
    },
    snapshot: () => ({
      ...counts,
      model: carrierId ? (codex.threadModel(carrierId) ?? null) : null,
    }),
    close() {
      codex.off("requestMethod", requestMethod);
      codex.off("notification", notification);
      codex.off("request", request);
    },
  };
}
