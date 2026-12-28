import { Button } from "@base-ui/react/button";
import { useState } from "react";
import type {
  CoraxCommandResult,
  DiagramView,
  Implementation,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { DiagramApi } from "./ImplementationPanel.js";
import {
  diagramExportText,
  exportReceipt,
  sameSnapshot,
  type ExportReceipt,
} from "./diagram-export-receipt.js";

// Own pending work above the version picker, but keep only bounded receipt metadata.
export function useDiagramExports(
  api: DiagramApi | undefined,
  sessionId?: string,
) {
  const [receipts, setReceipts] = useState<ExportReceipt[]>([]);
  const [pending, lock] = useState(false);
  async function save(
    report: Implementation,
    view: DiagramView,
    format: ExportReceipt["format"],
  ) {
    if (!api || pending || sessionId !== report.sessionId) return;
    const command = {
      type: "diagram.export",
      id: report.id,
      sessionId,
      view,
      format,
    } as const;
    lock(true);
    let result: CoraxCommandResult | undefined;
    try {
      result = await api(command);
    } catch {
      // A lost reply does not determine whether the export reached disk.
    } finally {
      const next = exportReceipt(command, report, result);
      setReceipts((prior) =>
        [
          ...prior.filter(
            (r) =>
              !sameSnapshot(r, next) || r.view !== view || r.format !== format,
          ),
          next,
        ].slice(-64),
      );
      lock(false);
    }
  }
  return { save, receipts, pending };
}

export function DiagramExports({
  t,
  report,
  view,
  disabled,
  exports: { save, receipts, pending },
}: Localized & {
  report: Implementation;
  view: DiagramView;
  disabled: boolean;
  exports: ReturnType<typeof useDiagramExports>;
}) {
  return (
    <>
      <div className="attempt-actions">
        {(["mmd", "svg"] as const).map((format) => (
          <Button
            key={format}
            disabled={disabled || pending}
            onClick={() => void save(report, view, format)}
          >
            {t("diagramExport")} · {format === "mmd" ? "Mermaid" : "SVG"}
          </Button>
        ))}
      </div>
      {receipts
        .filter((r) => sameSnapshot(r, report))
        .map(({ view, format, name, fallback, status }) => {
          const target = `${t(view === "sequence" ? "diagramSequence" : "diagramFlow")} · ${format === "mmd" ? "Mermaid" : "SVG"}`;
          const text = fallback && diagramExportText(report, view, t);
          const message =
            status === "saved"
              ? `${t("diagramSaved")} · ${name}`
              : t(
                  status === "failed"
                    ? "diagramExportFailed"
                    : "diagramExportUnknown",
                );
          return (
            <div key={`${view}:${format}`} className="diagram-receipt">
              <small role={status === "failed" ? "alert" : "status"}>
                {target} · {message}
              </small>
              {text && (
                <>
                  <strong>{t("diagramTextFallback")}</strong>
                  <pre
                    role="region"
                    aria-label={`${t("diagramTextFallback")} · ${target}`}
                    tabIndex={0}
                  >
                    {text}
                  </pre>
                </>
              )}
            </div>
          );
        })}
    </>
  );
}
