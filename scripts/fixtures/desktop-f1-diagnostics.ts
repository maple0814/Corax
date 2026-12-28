import type { ColdReason } from "./local-cold-contract.js";
import type { WindowLeg } from "./desktop-f1-contract.js";
import type { F1ToolFailure } from "./desktop-f1-tool.js";

export const f1DiagnosticPhases = [
  "runner_start",
  "awaiting_window_shutdown",
  "observer_snapshot",
  "tool_verification",
  "observer_verification",
  "runner_receipt",
  "runner_close",
  "codex_exit_check",
] as const;

export type F1DiagnosticPhase = (typeof f1DiagnosticPhases)[number];

export type F1ObserverDiagnostic = {
  requests: number;
  threads: number;
  turns: number;
  history: number;
  inputs: number;
  echoes: number;
  completed: number;
  interrupts: number;
  interrupted: number;
};

export type F1ToolDiagnostic = {
  failed: boolean;
  failureCode: F1ToolFailure | null;
  terminal: boolean;
  starts: number;
  completions: number;
  turnItems?: Array<{
    type: string | null;
    status: string | null;
    hasId: boolean;
    isCommandExecution: boolean;
    matchesExpectedCommand: boolean;
    exitCode: number | null;
  }>;
};

export type F1Diagnostic = {
  leg: WindowLeg;
  phase: F1DiagnosticPhase;
  reason: ColdReason | "assertion";
  observer?: F1ObserverDiagnostic;
  tool?: F1ToolDiagnostic;
};

export function f1DiagnosticLine(value: F1Diagnostic): string {
  return (
    "CORAX_F1_DIAGNOSTIC " +
    JSON.stringify({
      version: 1,
      leg: value.leg,
      phase: value.phase,
      reason: value.reason,
      ...(value.observer
        ? {
            observer: {
              requests: value.observer.requests,
              threads: value.observer.threads,
              turns: value.observer.turns,
              history: value.observer.history,
              inputs: value.observer.inputs,
              echoes: value.observer.echoes,
              completed: value.observer.completed,
              interrupts: value.observer.interrupts,
              interrupted: value.observer.interrupted,
            },
          }
        : {}),
      ...(value.tool
        ? {
            tool: {
              failed: value.tool.failed,
              failureCode: value.tool.failureCode,
              terminal: value.tool.terminal,
              starts: value.tool.starts,
              completions: value.tool.completions,
              ...(value.tool.turnItems
                ? { turnItems: value.tool.turnItems }
                : {}),
            },
          }
        : {}),
    })
  );
}
