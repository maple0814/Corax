import type { AgentMarkKind } from "../features/providers/agent-identity.js";
import "../styles/agent-mark.css";
import codexIcon from "../assets/agent-icons/codex.svg";
import claudeIcon from "../assets/agent-icons/claude.svg";
import deepseekIcon from "../assets/agent-icons/deepseek.svg";
import glmIcon from "../assets/agent-icons/glm.svg";
import qwenIcon from "../assets/agent-icons/qwen.svg";
import geminiIcon from "../assets/agent-icons/gemini.svg";
import grokIcon from "../assets/agent-icons/grok.svg";
import kimiIcon from "../assets/agent-icons/kimi.svg";

const assetMarks: Partial<
  Record<AgentMarkKind, { source: string; mode: "image" | "mask" }>
> = {
  codex: { source: codexIcon, mode: "mask" },
  claude: { source: claudeIcon, mode: "image" },
  deepseek: { source: deepseekIcon, mode: "image" },
  glm: { source: glmIcon, mode: "mask" },
  qwen: { source: qwenIcon, mode: "mask" },
  gemini: { source: geminiIcon, mode: "mask" },
  grok: { source: grokIcon, mode: "mask" },
  kimi: { source: kimiIcon, mode: "mask" },
};

export function AgentMark({
  kind,
  size = 18,
}: {
  kind: AgentMarkKind;
  size?: number;
}) {
  if (kind === "antigravity")
    return (
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        strokeWidth="3.5"
        strokeLinecap="round"
      >
        <path d="M2 18Q5 17 7 11" stroke="#36ac83" />
        <path d="M7 11Q10 2 13 6" stroke="#4795ed" />
        <path d="M13 6Q15 7 17 13" stroke="#9373d6" />
        <path d="M17 13Q19 18 22 18" stroke="#ec8463" />
      </svg>
    );
  const asset = assetMarks[kind];
  if (asset?.mode === "image")
    return (
      <img
        className={`agent-mark agent-mark-${kind} agent-mark-image`}
        src={asset.source}
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
    );
  if (asset?.mode === "mask")
    return (
      <span
        className={`agent-mark agent-mark-${kind}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <span
          className="agent-mark-mask"
          style={{
            maskImage: `url(${JSON.stringify(asset.source)})`,
            WebkitMaskImage: `url(${JSON.stringify(asset.source)})`,
          }}
        />
      </span>
    );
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
      ) : kind === "openai" ? (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M8.2 9.1 12 7l3.8 2.1v4.3L12 15.5l-3.8-2.1zM8.2 9.1 12 11l3.8-1.9M12 11v4.5" />
        </>
      ) : kind === "qwen" ? (
        <>
          <path d="M5 16.5a7 7 0 1 1 13.4-3.2c0 3.2-2.1 5.2-5.2 5.2H9" />
          <path d="M9 18.5h7.2M9 14h4.5" />
        </>
      ) : kind === "gemini" ? (
        <>
          <path d="M12 2.5c.5 4.8 2.7 7 7.5 9.5-4.8 2.5-7 4.7-7.5 9.5-.5-4.8-2.7-7-7.5-9.5 4.8-2.5 7-4.7 7.5-9.5Z" />
        </>
      ) : kind === "mistral" ? (
        <>
          <path d="M4 7h16v10H4zM7 4h4v3M13 4h4v3M7 17v3m5-3v3m5-3v3" />
          <path d="M8 11h8" />
        </>
      ) : kind === "grok" ? (
        <>
          <path d="m6 5 12 14M18 5 6 19" />
          <circle cx="12" cy="12" r="10" />
        </>
      ) : kind === "kimi" ? (
        <>
          <path d="M5 5v14m0-7 10-7m-10 7 10 7M15 5l4 3m-4 11 4-3" />
        </>
      ) : kind === "doubao" ? (
        <>
          <path d="M6 5h8a5 5 0 0 1 0 10H6z" />
          <path d="M10 9h6a3 3 0 0 1 0 6h-2" />
        </>
      ) : kind === "llama" ? (
        <>
          <path d="M8 5v8a4 4 0 0 0 8 0V5M8 8H5m14 0h-3M9 19h6" />
        </>
      ) : kind === "minimax" ? (
        <>
          <path d="M4 17V7l8 6 8-6v10M4 7h16" />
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
