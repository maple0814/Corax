import type { AgentIdentity } from "../features/providers/agent-identity.js";
import { AgentMark } from "./AgentMark.js";

export function AgentIdentityBadge({
  identity,
  className = "",
}: {
  identity: AgentIdentity;
  className?: string;
}) {
  return (
    <span className={`agent-identity-badge ${className}`.trim()}>
      <AgentMark kind={identity.kind} size={16} />
      <span>{identity.label}</span>
    </span>
  );
}
