import {
  flowLinks,
  isImplementation,
  sequenceLayout,
  type CoraxCommandResult,
  type DiagramCommand,
  type DiagramView,
  type Implementation,
} from "@corax/protocol";
import type { Text } from "../../app/workbench.js";

type ExportCommand = Extract<DiagramCommand, { type: "diagram.export" }>;
export type ExportStatus = "saved" | "failed" | "unknown";
export type ExportReceipt = Omit<ExportCommand, "type"> &
  Pick<Implementation, "createdAt" | "basis"> & {
    name?: string;
    fallback: boolean;
    status: ExportStatus;
  };

export function exportReceipt(
  command: ExportCommand,
  report: Implementation,
  result?: CoraxCommandResult,
): ExportReceipt {
  const { id, sessionId, format, view } = command;
  const { createdAt, basis } = report;
  const matches =
    report.sessionId === sessionId &&
    report.id === id &&
    result?.sessionId === sessionId;
  const name =
    matches && result?.ok && result.reportName?.endsWith(`.${format}`)
      ? result.reportName
      : undefined;
  const failed =
    matches && result?.ok === false && result.error?.code === "report_failed";
  return {
    id,
    sessionId,
    format,
    view,
    createdAt,
    basis,
    name,
    fallback: failed,
    status: name ? "saved" : failed ? "failed" : "unknown",
  };
}

export function sameSnapshot(
  receipt: ExportReceipt,
  report: Implementation | ExportReceipt,
) {
  return (
    receipt.sessionId === report.sessionId &&
    receipt.id === report.id &&
    receipt.createdAt === report.createdAt &&
    receipt.basis === report.basis
  );
}

// Only project enum labels and numeric references from the stored snapshot.
// Neither the server's error text nor the user's current search is an input.
export function diagramExportText(
  report: Implementation,
  view: DiagramView,
  t: Text,
) {
  if (!isImplementation(report) || !report.actions.length) return;
  const { actions } = report;
  const rows = actions.map(
    (action, i) =>
      `#${i + 1} · ${t(`diagram_${action.kind}`)} · F${action.file + 1} L${action.line}`,
  );
  if (view === "sequence") {
    const { messages } = sequenceLayout(actions);
    for (const [i, { from, to, reply }] of messages.entries())
      rows[i] += ` · P${from} ${reply ? "-->>" : "->>"} P${to}`;
  } else {
    for (const { start, label, end } of flowLinks(actions))
      rows[start] += ` · ${t(`diagram_${label}`)} → #${end + 1}`;
  }
  return [t("diagramStatic"), ...report.gaps.map(t), ...rows].join("\n");
}
