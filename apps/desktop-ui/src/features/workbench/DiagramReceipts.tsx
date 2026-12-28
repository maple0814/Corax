import type { Implementation } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { artifactAttempts, type VerifiedReport } from "./artifact-attempts.js";
import { AttemptEvidence } from "./AttemptEvidence.js";

export function DiagramReceipts({
  t,
  record,
  file,
  open,
}: Localized & {
  record: VerifiedReport;
  file: Implementation["files"][number];
  open: (key: string) => void;
}) {
  const items = artifactAttempts(record, file);
  if (!items.length) return null;
  return (
    <div
      className="diagram-receipts"
      role="group"
      aria-label={t("diagramFileEvidence")}
    >
      {items.map(({ action, index, step, attempt }) => (
        <div className="diagram-receipt" key={index}>
          <strong>
            {t(action === "created" ? "run_created" : "run_verified")} · #
            {index} · {step.stepId} · {step.title}
          </strong>
          <AttemptEvidence
            t={t}
            step={step.stepId}
            attempts={[attempt]}
            compact
            open={open}
          />
        </div>
      ))}
      <small>{t("diagramFileEvidence")}</small>
    </div>
  );
}
