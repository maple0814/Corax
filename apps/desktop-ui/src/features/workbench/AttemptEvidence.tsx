import { OpenSource } from "../studio/OpenSource.js";
import { Button } from "@base-ui/react/button";
import { ResourceLink } from "../desk/Links.js";
import { attemptAddress, fileAddress } from "../desk/resources.js";
import type { Localized } from "../../app/workbench.js";
import {
  attemptFactLabel,
  dispatchEvidence,
  lateBindingEvidence,
  workflowAttemptLabel,
  type WorkflowAttempt,
} from "./workflow-attempts.js";

export function AttemptEvidence({
  t,
  attempts,
  step,
  open,
  compact = false,
  returnKey,
}: Localized & {
  attempts: WorkflowAttempt[];
  step: string;
  open: (key: string) => void;
  compact?: boolean;
  returnKey?: string;
}) {
  return attempts.map((attempt) => {
    const { number, evidence, target, facts, unknownApiOutcome } = attempt;
    const label = t("workflowAttempt").replace("{number}", String(number));
    const last = facts.at(-1);
    const receipt = lateBindingEvidence(
      t,
      facts.find((f) => f.state === "stopping"),
      last,
    );
    return (
      <div key={number} className="workflow-attempt">
        <strong>
          {label} ·{" "}
          {unknownApiOutcome
            ? `${workflowAttemptLabel(t, attempt)} · #${evidence}`
            : (receipt ?? `${workflowAttemptLabel(t, attempt)} · #${evidence}`)}
        </strong>
        {unknownApiOutcome && (
          <small>
            {t("run_interrupted")} #{unknownApiOutcome.interruptedAt}
          </small>
        )}
        {!compact &&
          facts.map((f) => (
            <small key={f.index}>
              #{f.index} · {f.model} · {attemptFactLabel(t, f)} {f.file}{" "}
              {f.file && <OpenSource file={f.file} t={t} />}
            </small>
          ))}
        {typeof target === "string" ? (
          <small>
            {target === "unbound"
              ? dispatchEvidence(t, facts)
              : t("workflowUnavailable")}
          </small>
        ) : (
          <Button
            type="button"
            aria-label={`${t("workflowLocate")} · ${step} · ${label} · #${evidence}`}
            data-return-attempt={returnKey === target.key ? true : undefined}
            onClick={() => open(target.key)}
          >
            {t("workflowLocate")}
          </Button>
        )}
        <ResourceLink t={t} to={attemptAddress(facts[0])}>
          {t("deskOpenAttempt")} · #{evidence}
        </ResourceLink>
        {!compact &&
          facts.map((f) => (
            <ResourceLink key={f.index} t={t} to={fileAddress(f)} />
          ))}
      </div>
    );
  });
}
