import { builtinReviewSource } from "@corax/protocol";
import { Disclosure, DisclosureTitle } from "./ui/Disclosure.js";
import type { ReactElement } from "react";
import type { RecordedContext } from "../features/workbench/recorded-context.js";
import type { LocalizedView } from "../app/workbench.js";

const sources = {
  materials: "composerMaterials",
  skill: "contextSkillSource",
  memory: "memoryTitle",
  request: "contextRequest",
  workspace: "contextWorkspaceName",
  history: "contextHistory",
  agents: "contextRuleSource",
  standards: "contextRuleSource",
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
  context?: RecordedContext;
  heading?: ReactElement;
}): ReactElement {
  const estimate =
    context &&
    t("estimatedTokens").replace(
      "{count}",
      context.tokenEstimate.toLocaleString(language),
    );
  return (
    <Disclosure className={heading ? "run-context" : "context-sources"}>
      <DisclosureTitle>
        {heading ?? (
          <>
            {t("contextSources")} · {estimate}
          </>
        )}
      </DisclosureTitle>
      {!context && <small>{t("contextUnrecorded")}</small>}
      {heading && context && <small>{estimate}</small>}
      {context && (
        <small>
          {t("contextEstimateBasis").replace(
            "{bytes}",
            context.bytes.toLocaleString(language),
          )}
        </small>
      )}
      {context && <small>{t("contextRecorded")}</small>}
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
          <span>
            {fragment.source === "memory" && fragment.state === "included"
              ? `${t("contextMemorySource")} · ${context.memoryScopes?.map((scope) => t(`memory_${scope}`)).join(" / ") ?? t("contextScopeUnknown")}`
              : fragment.source === "skill" &&
                  fragment.provenance === builtinReviewSource.provenance
                ? t("contextSkillBundled")
                : t(sources[fragment.source]).replace(
                    "{file}",
                    fragment.provenance,
                  )}
          </span>
          <small>
            {fragment.state === "included"
              ? t("contextBytes").replace("{count}", String(fragment.bytes))
              : fragment.source === "history" && fragment.state === "empty"
                ? t("contextHistoryEmpty")
                : t(states[fragment.state])}
            {fragment.truncated &&
              fragment.state !== "omitted" &&
              ` · ${t("contextTruncated")}`}
            {fragment.redacted && ` · ${t("contextRedacted")}`}
          </small>
        </div>
      ))}
    </Disclosure>
  );
}
