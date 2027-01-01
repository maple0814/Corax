import {
  isApiResponseReceipt,
  type ApiResponseReceipt,
} from "./api-observation.js";
import { isChatPermission, type ChatPermission } from "./chat-permission.js";
import { remoteAgent, isRemoteRef } from "./model-ref.js";
import { record, digestText, planId } from "./plan.js";
import type { AgentPolicy } from "./policy.js";
export type HandoffCommand = {
  type: "agent.handoff";
  continuation?: ChatPermission;
  sessionId: string;
  target: string;
  historySource?: "corax";
};
export type Handoff = {
  target: string;
  live?: true;
  summary: string;
  digest: string;
  throughSeq: number;
  truncated: boolean;
};
export const handoffTool = "read_summary_v1" as const;
type HandoffToolReceipt = {
  method: "corax.read_handoff.v1";
  handoff: string;
  firstResponse?: ApiResponseReceipt;
};
export function isHandoffToolReceipt(
  value: unknown,
): value is HandoffToolReceipt {
  return (
    record(value) &&
    (Object.hasOwn(value, "firstResponse")
      ? Object.keys(value).length === 3 &&
        isApiResponseReceipt(value.firstResponse) &&
        value.firstResponse.model !== null
      : Object.keys(value).length === 2) &&
    value.method === "corax.read_handoff.v1" &&
    digestText(value.handoff)
  );
}
export function validHandoffToolEvent(
  value: Record<string, unknown>,
  payload: Record<string, unknown>,
) {
  if (payload.method === "corax.read_handoff.v1")
    return (
      value.type === "item.completed" &&
      !!value.threadId &&
      !!value.turnId &&
      !!value.itemId &&
      isHandoffToolReceipt(payload)
    );
  if (
    payload.handoffTool !== undefined &&
    (payload.handoffTool !== handoffTool ||
      ![
        "turn.started",
        "turn.completed",
        "turn.failed",
        "turn.interrupted",
      ].includes(String(value.type)) ||
      !value.turnId ||
      !value.threadId ||
      !!value.itemId ||
      !isRemoteRef(payload.main) ||
      !digestText(payload.handoff) ||
      !Number.isSafeInteger(payload.throughSeq) ||
      Number(payload.throughSeq) < 1 ||
      payload.nativeThread !== undefined ||
      payload.nativeMode !== undefined ||
      (value.type === "turn.started" && payload.source !== "api"))
  )
    return false;
  return true;
}

export function allowsHandoffTool(
  text: string,
  policy: Pick<AgentPolicy, "mode">,
) {
  return (
    routePrompt(text) === "native" &&
    delegationIntent(text, policy) === "native" &&
    !text.trimStart().startsWith("/")
  );
}
export function mainRef(v: unknown): v is string {
  return v === "codex" || isRemoteRef(v);
}
export function isHandoffCommand(v: unknown): v is HandoffCommand {
  return (
    record(v) &&
    v.type === "agent.handoff" &&
    Object.keys(v).length ===
      3 +
        Number(v.historySource !== undefined) +
        Number(v.continuation !== undefined) &&
    (v.historySource === undefined || v.historySource === "corax") &&
    (v.continuation === undefined ||
      (v.historySource === "corax" &&
        isChatPermission(v.continuation) &&
        isRemoteRef(v.target) &&
        !!remoteAgent(v.target))) &&
    planId(v.sessionId) &&
    mainRef(v.target)
  );
}
export function isHandoff(v: unknown): v is Handoff {
  return (
    record(v) &&
    Object.keys(v).length === 5 + Number(v.live !== undefined) &&
    (v.live === undefined ||
      (v.live === true &&
        isRemoteRef(v.target) &&
        !!remoteAgent(v.target) &&
        v.summary === "" &&
        v.truncated === false &&
        Number(v.throughSeq) > 0)) &&
    mainRef(v.target) &&
    typeof v.summary === "string" &&
    v.summary.length <= 8192 &&
    digestText(v.digest) &&
    Number.isSafeInteger(v.throughSeq) &&
    Number(v.throughSeq) >= 0 &&
    typeof v.truncated === "boolean"
  );
}
export type Route =
  | "native"
  | "unsupported"
  | "plan"
  | "compact"
  | "orchestrate"
  | "agents"
  | "status"
  | "stop"
  | "summary"
  | "workflow"
  | "invalid";
export function routePrompt(input: string): Route {
  const text = input.trim();
  const target = delegationTarget(text);
  if (target === "codex" || target === "executor") return "orchestrate";
  // A path such as /tmp/file and a quoted command are ordinary text. Match
  // names case-sensitively even though upper-case names are command-shaped.
  const name = /^\/([a-zA-Z][a-zA-Z0-9_-]*)(?:\s|$)/.exec(text)?.[1];
  if (!name) return explicitRequest.test(text) ? "orchestrate" : "native";
  if (name === "model" || name === "resume") return "unsupported";
  if (name === "plan" || name === "compact") return name;
  if (name === "skill") return "native";
  if (name !== "corax") return "native";
  if (/^\/corax\s+(orchestrate|delegate|parallel)\s+\S/.test(text))
    return "orchestrate";
  const local = text.slice(6).trim();
  return local === "agents" ||
    local === "status" ||
    local === "stop" ||
    local === "summary" ||
    local === "workflow"
    ? local
    : "invalid";
}

/** A slash command may be passed through only to a native Agent runtime. */
export function isNativeSlashCommand(input: string) {
  const name = /^\s*\/([a-zA-Z][a-zA-Z0-9_-]*)(?:\s|$)/.exec(input)?.[1];
  return !!name && name !== "model" && name !== "resume" && name !== "corax";
}

// Only the leading slash command selects a native mode. The body is data,
// including a second slash command, an address or a delegation verb.
export function nativePlanTask(input: string) {
  if (routePrompt(input) !== "plan") return undefined;
  return input.trimStart().slice(5).trimStart();
}

export function unsupportedNativeCommand(
  route: Route,
  planAvailable: boolean,
  compactAvailable = false,
) {
  return (
    route === "unsupported" ||
    (route === "compact" && !compactAvailable) ||
    (route === "plan" && !planAvailable)
  );
}

const orchestrationCommand =
  /^\/corax\s+(?:orchestrate|delegate|parallel)(?:\s+|$)/;
const explicitRequest =
  /^(?:请(?:帮我)?(?:编排|委派|并行处理)(?:[，,:：\s]|$)|orchestrate\s+)/i;
const policyRequest =
  /^(?:请)?(?:并行分析|分别检查|独立核验|parallelize|independently verify)(?:[，,:：\s]|$)/i;
// Only a standalone final clause can suppress a policy hint. It cannot grant
// authority, introduce a new command, or retarget an explicit address.
function declinesDelegation(text: string) {
  const last = /[，,。.;；:：!！\r\n]([^，,。.;；:：!！\r\n]*)[。.!！]?$/.exec(
    text,
  );
  if (!last) return false;
  const clause = last[1].trimStart();
  return (
    /^请?(?:这次|本次|本轮|这一轮)自己做$/.test(clause) ||
    /^请?(?:这次|本次|本轮|这一轮)?不要?(?:委派|编排)$/.test(clause) ||
    /^(?:please[ \t]+)?(?:do[ \t]+it[ \t]+yourself|(?:do[ \t]+not|don['’]t)[ \t]+delegate)(?:[ \t]+this[ \t]+(?:time|turn))?$/i.test(
      clause,
    )
  );
}
function exampleAtEnd(text: string) {
  const lines = text.split(/\r\n?|\n/);
  if (/^(?: {4}| {0,3}[>\t])/.test(lines.pop()!)) return true;
  let fence: string | undefined;
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!marker) continue;
    const [, run, rest] = marker;
    if (!fence) {
      if (run[0] !== "`" || !rest.includes("`")) fence = run;
    } else if (run.startsWith(fence) && !rest.trim()) fence = undefined;
  }
  return !!fence;
}
function dependsOnPolicy(text: string) {
  if (!policyRequest.test(text)) return false;
  const body = text.trimEnd();
  return !declinesDelegation(body) || exampleAtEnd(body);
}
const address =
  /^(?:@|delegate\s+to\s+@?|请(?:帮我)?委派给\s*@?)(\S+)(?:\s+|$)/i;
const addressStart = /^(?:@|delegate\s+to(?:\s|$)|请(?:帮我)?委派给)/i;
// Only a leading address is an instruction. Quotes and later mentions are data.
export function delegationTarget(input: string) {
  const body = input.trim().replace(orchestrationCommand, "");
  const match = address.exec(body);
  if (!match) return addressStart.test(body) ? "invalid" : undefined;
  const name = match[1].toLowerCase();
  const task = body.slice(match[0].length);
  if (!task || addressStart.test(task)) return "invalid";
  return name === "codex" || name === "executor" ? name : "invalid";
}
export function executionChoice(text: string, executor?: string) {
  const target = delegationTarget(text);
  if (
    target === "invalid" ||
    (target === "executor" && !executor) ||
    (target === "codex" &&
      (executor?.startsWith("remote:") || executor === "api:deepseek"))
  )
    return "invalid";
  return executor ||
    target ||
    /^(?:\/corax\s+delegate\s+|请(?:帮我)?委派(?:[，,:：\s]|$))/.test(
      text.trim(),
    )
    ? "independent"
    : "policy";
}
export function delegationIntent(
  text: string,
  policy: Pick<AgentPolicy, "mode">,
) {
  if (routePrompt(text) === "orchestrate" || delegationTarget(text))
    return "explicit";
  if (!dependsOnPolicy(text.trimStart()) || policy.mode === "manual")
    return "native";
  return policy.mode;
}

// Exiting either mode must not promote its body into another command.
export function needsNativePrefix(body: string) {
  const text = body.trimStart();
  return (
    routePrompt(text) !== "native" ||
    delegationTarget(text) !== undefined ||
    dependsOnPolicy(text) ||
    /^\/skill(?:\s|$)/.test(text)
  );
}

export function orchestrationInput(input: string, policy?: AgentPolicy) {
  const text = input.trimStart();
  const target = delegationTarget(text);
  const addressed = target === "codex" || target === "executor";
  const intent =
    !policy && dependsOnPolicy(text)
      ? "unknown"
      : delegationIntent(text, policy ?? { mode: "manual" });
  const enabled =
    orchestrationCommand.test(text) ||
    (intent !== "native" && intent !== "unknown" && target !== "invalid");
  const task = text.replace(orchestrationCommand, "");
  const body = addressed ? task.replace(address, "") : task;
  // Removing an outer address must not expose another command or a policy
  // trigger. The caller localizes the explicit one-turn opt-out in the draft.
  const optOut = enabled && needsNativePrefix(body);
  return {
    intent,
    enabled,
    target,
    optOut,
    toggled: enabled ? body : "/corax orchestrate " + input,
  };
}
