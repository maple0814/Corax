import type { AgentMarkKind } from "../features/providers/agent-identity.js";
import "../styles/agent-mark.css";

export function AgentMark({
  kind,
  size = 18,
}: {
  kind: AgentMarkKind;
  size?: number;
}) {
  return (
    <svg
      className={`agent-mark agent-mark-${kind}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {kind === "codex" ? (
        <>
          <rect x="1" y="1" width="22" height="22" rx="7" />
          <path d="m7 8 5-3 5 3v8l-5 3-5-3zM7 8l5 3 5-3m-5 3v8" />
        </>
      ) : kind === "claude" ? (
        <>
          <circle cx="12" cy="12" r="2.1" />
          <path d="M12 3.2v5.1m0 7.4v5.1M3.2 12h5.1m7.4 0h5.1M5.8 5.8l3.6 3.6m5.2 5.2 3.6 3.6m0-12.4-3.6 3.6m-5.2 5.2-3.6 3.6" />
        </>
      ) : kind === "deepseek" ? (
        <>
          <circle cx="12" cy="12" r="10.5" />
          <path d="M4.2 13.5c2.1 0 2.6-3 4.8-3s2.7 3 4.9 3 2.6-3 5.9-3M5.5 16.4c1.4 0 1.8-1.8 3.3-1.8s1.8 1.8 3.3 1.8 1.8-1.8 3.3-1.8 1.8 1.8 3.1 1.8" />
        </>
      ) : kind === "glm" ? (
        <>
          <rect x="1" y="1" width="22" height="22" rx="7" />
          <path d="M17.2 8.1A6 6 0 1 0 18 14h-5v-3h8v2a9 9 0 1 1-2-6.1" />
        </>
      ) : kind === "api" ? (
        <>
          <rect x="2" y="4" width="20" height="16" rx="5" />
          <path d="M8 10h.1m7.8 0h.1M8 15h8M12 4V2" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M9.6 9a2.5 2.5 0 1 1 4.2 1.8c-1.2 1.1-1.8 1.3-1.8 2.7m0 3.1v.1" />
        </>
      )}
    </svg>
  );
}
