import { Button } from "@base-ui/react/button";
import type { Localized } from "../../app/workbench.js";
import { useReviewControls, type ExtensionApi } from "./use-review-controls.js";
import { extensionIssues } from "./health.js";

type Props = Localized & {
  api: ExtensionApi;
  busy: boolean;
  discovery?: "failed" | "partial";
  sources?: string[];
  refresh: () => void;
};

export function ExtensionHealth({
  api,
  busy,
  discovery,
  refresh,
  t,
  sources,
}: Props) {
  const { report, pending, act } = useReviewControls(api);
  const issues = extensionIssues(report);
  const retryMcp = issues.includes("mcp_check_failed") && report?.controls?.mcp;
  if (!discovery && !issues.length) return null;
  return (
    <section role="alert">
      <strong>
        {t(
          report?.state === "blocked" || report?.health?.status === "blocked"
            ? "extHealthBlocked"
            : "extHealthAttention",
        )}
      </strong>
      {discovery && (
        <div className="studio-bar">
          <span>
            {t(
              discovery === "partial"
                ? "studioPartial"
                : "extIssue_discovery_failed",
            )}
          </span>
          {sources?.map((source) => (
            <code key={source}>{source}</code>
          ))}
          <Button onClick={refresh}>{t("studioRefresh")}</Button>
        </div>
      )}
      {!!issues.length && (
        <div className="studio-bar">
          {issues.map((issue) => (
            <span key={issue}>{t(`extIssue_${issue}`)}</span>
          ))}
          <Button
            disabled={!!pending || (busy && !!retryMcp)}
            onClick={() => void act(retryMcp ? "check-mcp" : "status")}
          >
            {t(retryMcp ? "extRetryCheck" : "ext_status")}
          </Button>
        </div>
      )}
    </section>
  );
}
