import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { renderDiagram } from "../src/orchestration/diagram-export.js";
import { snapshot } from "../src/orchestration/implementation.js";
import { writeReport } from "../src/persistence/workflows.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import {
  reopenExport,
  type ExpectedExport,
} from "./fixtures/diagram-reopen.js";
import { openFixture } from "./fixtures/runner-server.js";

// A false guard, a pending return and either outcome of the fallback share
// one cleanup block. Only normal completion proceeds to the final call.
const code = `async function run(ok) {
  try { if (ok) return await primary(); }
  catch (e) { await fallback(); }
  finally { await release(); }
  done();
}`;
const expected: ExpectedExport = {
  nodes: [
    "1 entry F1 L1",
    "2 condition F1 L2",
    "3 await F1 L2",
    "4 return F1 L2",
    "5 catch F1 L3",
    "6 await F1 L3",
    "7 finally F1 L4",
    "8 await F1 L4",
    "9 resume F1 L4",
    "10 call F1 L5",
  ],
  messages: [
    "P0->>P1",
    "P1->>P1",
    "P1->>P2",
    "P1-->>P1",
    "P1->>P1",
    "P1->>P3",
    "P1->>P1",
    "P1->>P4",
    "P1->>P1",
    "P1->>P5",
  ],
  edges: [
    "N0 -->|next| N1",
    "N1 -->|yes| N2",
    "N1 -->|no| N6",
    "N2 -->|error| N4",
    "N2 -->|next| N3",
    "N3 -->|cleanup| N6",
    "N4 -->|next| N5",
    "N5 -->|always| N6",
    "N6 -->|next| N7",
    "N7 -->|next| N8",
    "N8 -->|normal| N9",
  ],
  lanes: ["P0", "P1", "P2", "P3", "P4", "P5"],
  sequenceWidth: 1190,
  // The false guard, catch and return occupy three simultaneous bypass lanes.
  flowWidth: 568,
  height: 732,
};

test("saved cleanup exports retain the pending return, catch, shared cleanup and normal continuation", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  writeFileSync(join(f.workspace, "run.ts"), code);
  const report = snapshot(
    new ApprovedFiles(f.workspace),
    "s",
    { id: "t", status: "completed", files: new Map() },
    ["run.ts"],
  );
  for (const view of ["sequence", "flow"] as const) {
    for (const format of ["svg", "mmd"] as const) {
      const name = writeReport(
        join(f.workspace, "fixture.sqlite"),
        format,
        renderDiagram(report, view, format),
      );
      reopenExport(join(f.workspace, name), view, format, expected);
    }
  }
});
