import type { Implementation } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { nativeFlow } from "./native-flow.js";

export function nativeReportRun(c: ConversationUiState, turnId: string) {
  const matches = c.instances?.filter(
    (row) => row.role === "main" && row.turn === turnId,
  );
  if (matches?.length !== 1) return;
  const run = nativeFlow(c, false).runs.find(({ main }) => main === matches[0]);
  if (run && run.main.firstSeq === run.main.nativeReceipt.start) return run;
}

// The report owns its receipts. A retained preview can explain a receipt,
// never supply a missing one or change the recorded outcome.
export function nativeTestTrace(
  c: ConversationUiState,
  report: Implementation,
) {
  if (
    report.source !== "native" ||
    report.tests === "unknown" ||
    report.sessionId !== c.sessionId
  )
    return [];
  const run = nativeReportRun(c, report.basis);
  const main = run?.main;
  const tools =
    main?.end &&
    main.nativeReceipt.end &&
    !main.nativeReceipt.compact &&
    main.state === report.status &&
    main.key === `main:${report.basis}`
      ? run?.steps.filter((s) => s.kind === "tool")
      : undefined;
  return report.tests.map((test) => {
    const matches = tools?.filter((s) => s.last === test.seq);
    const entry =
      matches?.length === 1 ? matches[0].activity.execution : undefined;
    const tool = entry?.tool;
    const preview =
      tool?.kind === "command" &&
      !tool.truncated &&
      tool.command === `node --test ${test.path}` &&
      tool.exitCode === test.exitCode &&
      tool.status === (test.exitCode === 0 ? "completed" : "failed")
        ? entry
        : undefined;
    // Both references are immutable event numbers in this native snapshot.
    // A later completion is evidence of ordering, never of test coverage.
    const laterFiles = report.files.filter(
      ({ step, evidence }) =>
        step === null &&
        evidence !== null &&
        evidence > test.seq &&
        (!main?.nativeReceipt.end ||
          (test.seq > main.nativeReceipt.start &&
            evidence < main.nativeReceipt.end)),
    );
    return { test, preview, ...(laterFiles.length ? { laterFiles } : {}) };
  });
}
