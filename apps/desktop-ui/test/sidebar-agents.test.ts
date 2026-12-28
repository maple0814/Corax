import assert from "node:assert/strict";
import test from "node:test";
import { activeSidebarAgents } from "../src/app/sidebar-agents.js";
import type { Instance } from "../src/features/workbench/agent-projection.js";

const row = (key: string, updated: string, end?: string): Instance => ({
  key,
  role: "delegated",
  start: updated,
  updated,
  end,
  state: end ? "completed" : "running",
});

test("sidebar lists every unclosed agent newest first", () => {
  const rows = activeSidebarAgents([
    row("done", "2026-12-27T00:04:00.000Z", "2026-12-27T00:05:00.000Z"),
    row("old", "2026-12-27T00:01:00.000Z"),
    row("new", "2026-12-27T00:03:00.000Z"),
  ]);
  assert.deepEqual(
    rows.map((item) => item.key),
    ["new", "old"],
  );
});

test("sidebar keeps an unconfirmed agent visible for reconciliation", () => {
  const rows = activeSidebarAgents(
    [
      {
        ...row(
          "unknown",
          "2026-12-27T00:02:00.000Z",
          "2026-12-27T00:03:00.000Z",
        ),
        state: "unknown",
        reconciliationRequired: true,
      },
    ],
    false,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.state, "unknown");
});

test("sidebar hides a reconciled unknown agent after reconnect", () => {
  const rows = activeSidebarAgents([
    {
      ...row("unknown", "2026-12-27T00:02:00.000Z", "2026-12-27T00:03:00.000Z"),
      state: "unknown",
      reconciliationRequired: true,
    },
  ]);
  assert.equal(rows.length, 0);
});

test("sidebar does not retain an ordinary terminal unknown agent", () => {
  const rows = activeSidebarAgents([
    {
      ...row("unknown", "2026-12-27T00:02:00.000Z", "2026-12-27T00:03:00.000Z"),
      state: "unknown",
    },
  ]);
  assert.equal(rows.length, 0);
});
