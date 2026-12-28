import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import {
  reopenExport,
  type ExpectedExport,
} from "../../apps/runner/test/fixtures/diagram-reopen.js";
import { fileDigest } from "../../apps/runner/src/persistence/backup.js";
import { exportsAt } from "./payment-results.js";

// Fixed expectations from the two source definitions. No edge may join the
// two independently declared functions, even when their event order changes.
const first: ExpectedExport = {
  lanes: ["P0", "P1", "P2"],
  sequenceWidth: 650,
  height: 348,
  nodes: ["1 entry F1 L1", "2 return F1 L1", "3 entry F2 L1", "4 return F2 L1"],
  messages: ["P0->>P1", "P1-->>P0", "P0->>P2", "P2-->>P0"],
  edges: ["N0 -->|next| N1", "N2 -->|next| N3"],
};
const second: ExpectedExport = {
  lanes: first.lanes,
  sequenceWidth: 650,
  height: 604,
  nodes: [
    "1 entry F1 L1",
    "2 condition F1 L2",
    "3 return F1 L2",
    "4 condition F1 L3",
    "5 return F1 L3",
    "6 return F1 L4",
    "7 entry F2 L1",
    "8 return F2 L1",
  ],
  messages: [
    "P0->>P1",
    "P1->>P1",
    "P1-->>P0",
    "P1->>P1",
    "P1-->>P0",
    "P1-->>P0",
    "P0->>P2",
    "P2-->>P0",
  ],
  edges: [
    "N0 -->|next| N1",
    "N1 -->|yes| N2",
    "N1 -->|no| N3",
    "N3 -->|yes| N4",
    "N3 -->|no| N5",
    "N6 -->|next| N7",
  ],
};
export function pairedExports(database: string, selected: string[]) {
  assert.equal(selected.length, 8);
  const stamp = () => {
    assert.deepEqual(exportsAt(database), [...selected].sort());
    return selected
      .flatMap((name) => [name, name + ".receipt"])
      .map((name) => {
        const path = join(dirname(database), name),
          st = lstatSync(path);
        assert(
          st.isFile() &&
            st.nlink === 1 &&
            st.size > 0 &&
            st.size < (name.endsWith(".receipt") ? 8192 : 32768) &&
            realpathSync(path) === path,
        );
        return [name, st.dev, st.ino, fileDigest(path)];
      });
  };
  const before = stamp();
  for (const [index, name] of selected.entries()) {
    const format = index % 2 ? "svg" : "mmd",
      view = index % 4 < 2 ? "sequence" : "flow";
    assert(name.endsWith("." + format));
    reopenExport(
      join(dirname(database), name),
      view,
      format,
      index < 4 ? first : second,
    );
  }
  console.log("paired exports verified", {
    versions: 2,
    views: 2,
    formats: 2,
    files: selected.length,
  });
  return () => assert.deepEqual(stamp(), before);
}
