import type { ReactElement } from "react";
import type { ContextAudit } from "@corax/protocol";
import type { LocalizedView } from "../app/workbench.js";

const sources = {
  skill: "extensionTitle",
  memory: "memoryTitle",
  request: "contextRequest",
  workspace: "localWorkspace",
  history: "contextHistory",
  agents: "contextAgents",
  standards: "contextStandards",
} as const;
const states = {
  missing: "contextMissing",
  unavailable: "contextUnreadable",
  empty: "contextEmpty",
  omitted: "contextOmitted",
} as const;

export function ContextSources({
  context,
  heading,
  t,
  language,
}: LocalizedView & {
  context?: ContextAudit;
  heading?: ReactElement;
}): ReactElement {
  const estimate =
    context &&
    t("estimatedTokens").replace(
      "{count}",
      context.tokenEstimate.toLocaleString(language),
    );
  return (
    <details className={heading ? "run-context" : "context-sources"}>
      <summary>
        {heading ?? (
          <>
            {t("contextSources")} · {estimate}
          </>
        )}
      </summary>
      {!context && <small>{t("contextUnrecorded")}</small>}
      {heading && context && <small>{estimate}</small>}
      {context && context.historyThroughSeq > 0 && (
        <small className="history-through">
          {t("contextThrough").replace(
            "{sequence}",
            String(context.historyThroughSeq),
          )}
        </small>
      )}
      {context?.fragments.map((fragment) => (
        <div key={fragment.source}>
          <span>{t(sources[fragment.source])}</span>
          <small>
            {fragment.state === "included"
              ? t("contextBytes").replace("{count}", String(fragment.bytes))
              : t(states[fragment.state])}
            {fragment.truncated &&
              fragment.state !== "omitted" &&
              ` · ${t("contextTruncated")}`}
            {fragment.redacted && ` · ${t("contextRedacted")}`}
          </small>
        </div>
      ))}
    </details>
  );
}
