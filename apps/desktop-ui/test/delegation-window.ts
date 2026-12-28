import {
  decodeCoraxRequestEnvelope,
  isCoraxEvent,
  isCoraxCommandResultEnvelope,
  defaultPolicy,
  type CoraxEvent,
  type CoraxCommand,
  type PlanDraft,
} from "@corax/protocol";

import { watchIntervention } from "./intervention-replay-window.js";

// Decode the desktop traffic. Only the explicit retry run hides a frame range from the UI.
export function observeDelegation(
  paired = false,
  returned = false,
  leg?: string,
  retry = false,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error();
  const expectedErrors: string[] = [];
  const intervention =
    paired && retry && leg === "paired-run" ? watchIntervention() : undefined;
  const extra = retry ? 4 : 0;
  const revising = paired && leg === "paired-revise";
  const restoring = paired && leg === "paired-restore";
  const replay: CoraxEvent[] = [];
  const events: CoraxEvent[] = [],
    commands: CoraxCommand[] = [];
  const send = WebSocket.prototype.send;
  const requests = new Map<string, string>();
  const sockets = new Set<WebSocket>();
  let failure: string | undefined;
  function receive(frame: MessageEvent<string>) {
    try {
      const msg = JSON.parse(frame.data);
      if (msg.kind === "event") {
        if (!isCoraxEvent(msg.event)) throw Error();
        const { type, payload } = msg.event;
        if (
          ((type.startsWith("approval.") || type === "activity.updated") &&
            !(
              revising &&
              msg.event.turnId === "pair-edit" &&
              msg.event.itemId === "guard-edit" &&
              msg.event.sessionId === replay[0]?.sessionId &&
              msg.event.threadId === replay[0]?.threadId
            )) ||
          type === "history.imported" ||
          (type === "agent.observed" &&
            payload.kind !== (paired ? "api" : "usage"))
        )
          failure = "unexpected_activity";
        if (
          [
            "runner.error",
            "turn.failed",
            "turn.interrupted",
            "workflow.unavailable",
            "plan.invalid",
          ].includes(type) ||
          (type === "run.fact" &&
            ["failed", "cancelled", "interrupted"].includes(
              String(payload.state),
            ))
        )
          failure = "failed_terminal";
        events.push(msg.event);
      } else if (!isCoraxCommandResultEnvelope(msg)) failure = "invalid_result";
      else if (!msg.ok) {
        const action = requests.get(msg.requestId)?.replaceAll(".", "_");
        if (
          (revising || restoring) &&
          ((action === "diagram_source" &&
            msg.error?.code === "evidence_stale") ||
            (action === "diagram_diff" &&
              msg.error?.code === "diff_unavailable"))
        ) {
          expectedErrors.push(msg.error.code);
          return;
        }
        // Local replay does not attach a live native model or compact capability.
        if (
          paired &&
          action === "session_status" &&
          msg.error?.code === "session_not_found" &&
          !events.length
        )
          return;
        failure =
          paired && action
            ? `rejected_${action}_${msg.error?.code}`
            : "invalid_result";
      } else if (paired && msg.events) {
        // The cold seven-event page is distinct from the two subsequent gap checks.
        if (
          intervention &&
          sockets.size > 1 &&
          requests.get(msg.requestId) === "session.replay"
        )
          return;
        if (
          !msg.replayComplete ||
          replay.length ||
          msg.events.length > (restoring ? 38 : returned ? 28 : 22) + extra ||
          !msg.events.every(isCoraxEvent)
        )
          throw Error();
        replay.push(...msg.events);
      }
    } catch {
      failure = "invalid_event";
    }
  }
  WebSocket.prototype.send = function (raw) {
    if (this.url === "ws://127.0.0.1:4310/ws") {
      if (!sockets.has(this)) {
        sockets.add(this);
        this.addEventListener("message", receive, true);
      }
      try {
        const request =
          typeof raw === "string" &&
          decodeCoraxRequestEnvelope(JSON.parse(raw));
        if (!request || sockets.size > (intervention ? 3 : 1)) throw Error();
        // Attach after opening the saved group. The first live event is its approval.
        if (
          intervention &&
          typeof raw === "string" &&
          (request.command.type === "plan.review" || intervention.sockets.size)
        )
          intervention.observe(this, raw);
        requests.set(request.requestId, request.command.type);
        commands.push(request.command);
      } catch {
        failure = "invalid_request";
      }
    }
    return send.call(this, raw);
  };
  return {
    events,
    intervention,
    expectedErrors,
    replay,
    commands,
    failure: () => failure,
    dispose() {
      WebSocket.prototype.send = send;
      intervention?.dispose();
      for (const socket of sockets)
        socket.removeEventListener("message", receive, true);
    },
  };
}

export const policy = defaultPolicy;
export const proposal: PlanDraft = {
  summary: "Two independent read-only markers",
  risks: [],
  steps: ["guard", "notify"].map((stepId, i) => {
    const marker = i ? "BETA" : "ALPHA";
    return {
      stepId,
      title: stepId,
      description: `Return exactly ${marker} as the summary. No tools or files.`,
      dependsOn: [],
      executorProfileId: "codex",
      allowedCapabilities: ["read"],
      workspaceScope: [],
      expectedArtifacts: [],
      timeout: 120,
      retryPolicy: { maxRetries: i ? 0 : 1 },
      acceptanceCriteria: [`Summary equals ${marker}`],
    };
  }),
};

// Ignore JSON key order, but reject additions, omissions and any value change.
export function exact(value: unknown, expected: unknown): boolean {
  if (value === expected) return true;
  if (
    !value ||
    !expected ||
    typeof value !== "object" ||
    typeof expected !== "object" ||
    Array.isArray(value) !== Array.isArray(expected)
  )
    return false;
  return (
    Object.keys(value).length === Object.keys(expected).length &&
    Object.entries(expected).every(
      ([k, v]) => Object.hasOwn(value, k) && exact(Reflect.get(value, k), v),
    )
  );
}
