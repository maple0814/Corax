import type { Implementation } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Text } from "../../app/workbench.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { nativeTestTrace } from "./native-test-trace.js";

export function ReportTests({
  conversation,
  report,
  t,
}: {
  conversation: ConversationUiState;
  report: Implementation;
  t: Text;
}) {
  const rows = nativeTestTrace(conversation, report);
  if (!rows.length) return null;
  return (
    <div className="diagram-receipts">
      {report.status !== "completed" && (
        <small role="status">
          {t("diagramTestTurnStopped").replace(
            "{status}",
            t(`instance_${report.status}`),
          )}
        </small>
      )}
      {rows.map(({ test, preview, laterFiles }) => {
        const label = `#${test.seq} · ${test.path} · ${t("activityExit").replace("{code}", String(test.exitCode))}`;
        return (
          <div key={test.seq} className="diagram-test-result">
            {preview?.tool.kind !== "command" ? (
              <small>
                {label} · {t("diagramTestMissing")}
              </small>
            ) : (
              <Disclosure
                className="diagram-test-trace"
                data-reading={`test:${report.id}:${test.seq}`}
              >
                <DisclosureTitle>{label}</DisclosureTitle>
                <small>
                  {t("diagramTestCommand")} · {preview.itemId}
                </small>
                <pre>{preview.tool.command}</pre>
                {preview.truncated && <small>{t("activityTruncated")}</small>}
                {preview.output ? (
                  <pre aria-label={t("activityOutput")}>{preview.output}</pre>
                ) : (
                  <small>{t("diagramTestNoOutput")}</small>
                )}
              </Disclosure>
            )}
            {laterFiles && (
              <small className="diagram-test-later">
                {t("diagramTestLaterFiles")}{" "}
                {laterFiles
                  .map((f) => `#${f.evidence} · ${f.path}`)
                  .join(" · ")}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
