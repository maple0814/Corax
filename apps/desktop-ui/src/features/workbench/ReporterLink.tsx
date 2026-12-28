import { Button } from "@base-ui/react/button";
import type { Localized } from "../../app/workbench.js";
import type { ReporterReference, ReporterTarget } from "./reporter-target.js";

export function ReporterLink({
  t,
  target,
  open,
  origin,
}: Localized & {
  target?: ReporterTarget;
  open?: (target: ReporterReference) => void;
  origin?: ReporterReference;
}) {
  if (!target) return null;
  if (!open || target === "unverified")
    return <small>{t("reporterUnverified")}</small>;
  const first = t("instanceFirstEvent").replace(
    "{number}",
    String(target.firstSeq),
  );
  return (
    <Button
      type="button"
      className="reporter-link"
      aria-label={`${t("workflowLocate")} · ${t("instance_reporter")} · ${first}`}
      data-return-reporter={
        origin?.key === target.key && origin.firstSeq === target.firstSeq
          ? true
          : undefined
      }
      onClick={() => open(target)}
    >
      {t("workflowLocate")} · {first}
    </Button>
  );
}
