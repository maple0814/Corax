import type { CoraxCommand, CoraxCommandResultEnvelope } from "./index.js";

// Never retain the original request here: it may contain chat text or a key.
export type ResultTarget = {
  type: CoraxCommand["type"];
  sessionId?: string;
  threadId?: string;
  localClose?: boolean;
  authAction?: "status" | "start" | "cancel";
  channelAction?: import("./channels.js").ChannelCommand["action"];
  providerAction?: Extract<CoraxCommand, { type: "provider.manage" }>["action"];
};

export function matchesResultTarget(
  {
    type,
    sessionId,
    threadId,
    localClose,
    authAction,
    channelAction,
    providerAction,
  }: ResultTarget,
  result: CoraxCommandResultEnvelope,
): boolean {
  if (result.runtime !== undefined && type !== "session.status") return false;
  if (
    (result.extension !== undefined) !==
    (result.ok && type === "extension.manage")
  )
    return false;
  if ((result.desk !== undefined) !== (result.ok && type === "desk.action"))
    return false;
  if (
    (result.channels !== undefined) !==
      (result.ok && type === "channel.manage") ||
    (result.channels !== undefined &&
      result.channels.action !== channelAction) ||
    (result.agentAuth !== undefined) !== (result.ok && type === "agent.auth") ||
    (result.agentAuth?.state === "waiting" &&
      result.agentAuth.userCode !== undefined &&
      authAction !== "status")
  )
    return false;
  if (
    (result.transcript !== undefined) !==
    (result.ok && type === "session.transcript")
  )
    return false;
  if (
    (result.messageSearch !== undefined) !==
    (result.ok && type === "session.search")
  )
    return false;
  if (
    result.ok &&
    ((result.storage !== undefined) !== (type === "storage.info") ||
      (result.storageClear !== undefined) !== (type === "storage.clear"))
  )
    return false;
  if (type === "session.close") {
    if (
      result.turnId !== undefined ||
      result.readOnly !== undefined ||
      (result.sessionId !== undefined && result.sessionId !== sessionId) ||
      (result.threadId !== undefined && result.threadId !== threadId)
    )
      return false;
    if (!result.ok) return result.error !== undefined;
    if (
      !sessionId ||
      result.sessionId !== sessionId ||
      (localClose && (!threadId || result.threadId !== threadId))
    )
      return false;
  }
  if (type === "turn.send") {
    // A refusal can precede session lookup. A successful start (including a
    // deduplicated receipt) must identify the selected logical stream.
    if (result.sessionId !== undefined && result.sessionId !== sessionId)
      return false;
    if (!result.ok)
      return result.error !== undefined && result.readOnly === undefined;
    if (
      !sessionId ||
      !threadId ||
      result.sessionId !== sessionId ||
      result.threadId !== threadId ||
      !result.turnId
    )
      return false;
  }
  if (type.startsWith("history.")) {
    if (
      result.turnId !== undefined ||
      (result.threadId !== undefined && result.threadId !== threadId) ||
      (result.sessionId !== undefined &&
        result.sessionId !== sessionId &&
        !(result.ok && type === "history.import" && sessionId === undefined))
    )
      return false;
    if (!result.ok)
      return result.error !== undefined && result.readOnly === undefined;
    if (result.threadId !== undefined && type !== "history.rebuild")
      return false;
  }
  if (!result.ok) return true;
  const providerResultInvalid =
    type === "provider.manage" &&
    (providerAction === "probe"
      ? result.providerProbe === undefined || result.providers !== undefined
      : providerAction === "discover-local"
        ? result.providerDiscovery === undefined ||
          result.providers !== undefined
        : result.providers === undefined ||
          result.providerProbe !== undefined ||
          result.providerDiscovery !== undefined);
  if (
    (result.handoff !== undefined) !== (type === "agent.handoff") ||
    (result.providers !== undefined &&
      (type !== "provider.manage" || providerAction === "probe")) ||
    (result.providerProbe !== undefined &&
      (type !== "provider.manage" || providerAction !== "probe")) ||
    (result.providerDiscovery !== undefined &&
      (type !== "provider.manage" ||
        (providerAction !== "discover-local" &&
          providerAction !== "import-local"))) ||
    providerResultInvalid ||
    (result.profile !== undefined) !== (type === "agent.profile") ||
    (result.readOnly !== undefined) !== (type === "session.open") ||
    (result.status !== undefined &&
      type !== "session.open" &&
      type !== "session.status") ||
    (result.turnId !== undefined &&
      (type === "session.create" ||
        type === "session.open" ||
        type === "session.status")) ||
    (result.nativeSelection !== undefined && type !== "session.status") ||
    (result.nativePersistence !== undefined &&
      type !== "session.create" &&
      type !== "session.open") ||
    (result.continuation !== undefined && type !== "session.open") ||
    (result.nativeHistory !== undefined) !== (type === "history.native") ||
    (result.rebuild !== undefined) !== (type === "history.preview") ||
    (result.sessions !== undefined) !== (type === "session.list") ||
    (result.events !== undefined) !== (type === "session.replay")
  )
    return false;
  switch (type) {
    case "agent.handoff":
      return (
        !!sessionId &&
        result.sessionId === sessionId &&
        result.threadId === undefined &&
        result.turnId === undefined
      );
    case "provider.manage":
      return (
        result.sessionId === undefined &&
        result.threadId === undefined &&
        result.turnId === undefined
      );
    case "session.create":
      return !!result.sessionId && !!result.threadId;
    case "session.open":
      return result.sessionId === sessionId && !!result.threadId;
    case "session.transcript":
      return (
        !!sessionId &&
        !!threadId &&
        result.sessionId === sessionId &&
        result.threadId === threadId &&
        !!result.transcript
      );
    case "runtime.control":
      return (
        !!sessionId &&
        result.sessionId === sessionId &&
        !!threadId &&
        result.threadId === threadId &&
        !result.turnId
      );
    case "session.status":
      return (
        result.sessionId === sessionId &&
        (threadId === undefined || threadId === result.threadId) &&
        !!result.threadId &&
        result.status !== undefined
      );
    case "history.import":
      return !!result.sessionId;
    case "history.rebuild":
      return (
        !!threadId &&
        result.threadId === threadId &&
        !!sessionId &&
        result.sessionId === sessionId
      );
    case "history.native":
      return (
        result.sessionId === sessionId &&
        (sessionId === undefined ||
          (result.nativeHistory?.length === 1 &&
            result.nativeHistoryTruncated === false))
      );
    case "history.preview":
    case "session.replay":
      return result.sessionId === sessionId;
    default:
      return true;
  }
}
