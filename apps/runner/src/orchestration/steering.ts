import {
  isSteerCommand,
  remoteAgent,
  isCodexRelayInstance,
  relayWorkerVersion,
  nativeKey,
  steerableStep,
  type PlanStep,
  type SteerCommand,
  type SteeringStatus,
} from "@corax/protocol";
import type { Binding, Steer } from "../harness/worker.js";
import { redactSensitiveText } from "../security/redaction.js";
import type { Session, SessionEventSink } from "./session-port.js";

export type SteeringSlot = {
  nativeThread: string;
  nativeTurn: string;
  send: Steer;
  check: () => void;
  used: boolean;
};
export function workerSteering(
  step: PlanStep,
  { profile }: Binding,
  id: { nativeThread: string; nativeTurn: string } | { callId: string },
  send: Steer | undefined,
  check: () => void,
): SteeringSlot | undefined {
  if (
    !send ||
    !("nativeTurn" in id) ||
    !nativeKey(id.nativeThread) ||
    !nativeKey(id.nativeTurn) ||
    profile.id !== step.executorProfileId ||
    profile.harness !== "codex" ||
    !profile.version ||
    !steerableStep(step, profile.version) ||
    (profile.version === relayWorkerVersion
      ? process.platform !== "win32" ||
        remoteAgent(profile.ref) !== "codex" ||
        !isCodexRelayInstance(profile.agentInstanceId)
      : process.platform !== "darwin" ||
        !/^codex:[a-f0-9]{32}$/.test(profile.agentInstanceId ?? ""))
  )
    return;
  return { ...id, send, check, used: false };
}
const refused = {
  ok: false,
  error: { code: "steer_refused", message: "Steering refused" },
};
const unknown = {
  ok: false,
  error: { code: "steer_unknown", message: "Steering unconfirmed" },
};
export async function steerAttempt(
  session: Session,
  cmd: SteerCommand,
  slot: SteeringSlot | undefined,
  current: () => boolean,
  emit: SessionEventSink,
) {
  if (
    !slot ||
    slot.used ||
    !isSteerCommand(cmd) ||
    cmd.sessionId !== session.id ||
    !current() ||
    slot.nativeThread !== cmd.nativeThread ||
    slot.nativeTurn !== cmd.nativeTurn ||
    redactSensitiveText(cmd.text) !== cmd.text
  )
    return refused;
  const { runId, revisionId, hash, stepId, attempt, nativeThread, nativeTurn } =
    cmd;
  const record = (status: SteeringStatus) =>
    emit("attempt.steering", session, {
      runId,
      revisionId,
      hash,
      stepId,
      attempt,
      nativeThread,
      nativeTurn,
      status,
    });
  let pending = false;
  let status: SteeringStatus;
  try {
    slot.check();
    slot.used = true;
    const prompt =
      "Clarification only for this approved read-only step. Keep the same scope, no tools or files. Preserve the required JSON response. User clarification: " +
      JSON.stringify(cmd.text);
    status = await slot.send(prompt, () => {
      if (pending || !current()) throw Error("steer_refused");
      record("pending");
      pending = true;
    });
  } catch {
    status = "unknown";
  }
  if (!pending) return refused;
  // The next fact (including stop or retry) closes this slot. An unfinished
  // intent remains unconfirmed on replay; never append to a newer attempt.
  if (!current()) return unknown;
  if (status !== "accepted" && status !== "refused") status = "unknown";
  record(status);
  return status === "accepted"
    ? { ok: true, sessionId: session.id }
    : status === "refused"
      ? refused
      : unknown;
}
