import assert from "node:assert/strict";
import test from "node:test";
import { f1DiagnosticLine } from "../../../scripts/fixtures/desktop-f1-diagnostics.js";

test("F1 diagnostic receipts expose bounded phase and counter data only", () => {
  const line = f1DiagnosticLine({
    leg: "reopen",
    phase: "tool_verification",
    reason: "assertion",
    observer: {
      requests: 5,
      threads: 1,
      turns: 1,
      history: 0,
      inputs: 1,
      echoes: 1,
      completed: 1,
      interrupts: 0,
      interrupted: 0,
    },
    tool: {
      failed: true,
      failureCode: "invalid_command_event",
      terminal: true,
      starts: 1,
      completions: 1,
    },
  });
  const prefix = "CORAX_F1_DIAGNOSTIC ";
  assert(line.startsWith(prefix));
  assert.deepEqual(JSON.parse(line.slice(prefix.length)), {
    version: 1,
    leg: "reopen",
    phase: "tool_verification",
    reason: "assertion",
    observer: {
      requests: 5,
      threads: 1,
      turns: 1,
      history: 0,
      inputs: 1,
      echoes: 1,
      completed: 1,
      interrupts: 0,
      interrupted: 0,
    },
    tool: {
      failed: true,
      failureCode: "invalid_command_event",
      terminal: true,
      starts: 1,
      completions: 1,
    },
  });
  assert.doesNotMatch(
    line,
    /"(?:prompt|command|secret|threadId|turnId|model)"\s*:/,
  );
});
