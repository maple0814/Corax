import assert from "node:assert/strict";
import type { Implementation } from "@corax/protocol";
import type { ExpectedExport } from "./diagram-reopen.js";

// Fixed against the four F2 source files. A reference at a call site and a
// declaration in a different file do not prove the same runtime participant.
export function paymentExpectations(v2: boolean) {
  const rows = [
    "1:2 module entry callback",
    "1:3 callback condition not.valid",
    "1:3 callback throw unknown",
    "1:4 callback await settle",
    "1:4 callback return unknown",
    "2:3 module entry settle",
    ...(v2
      ? [
          "2:4 settle call seen",
          "2:4 settle condition seen",
          "2:4 settle return unknown",
        ]
      : []),
    "2:5 settle call credit",
    "2:6 settle await notify",
    "2:6 settle catch error",
    "2:6 settle call queue",
    "2:7 settle return unknown",
    "3:2 module entry seen",
    "3:2 seen call entries.includes",
    "3:2 seen return entries.includes",
    "3:3 module entry credit",
    "3:3 credit call entries.push",
    "4:1 module entry notify",
    "4:1 notify return id",
    "4:2 module entry queue",
    "4:2 queue throw unknown",
  ];
  const participants = [
    "caller",
    "1:callback",
    "1:settle",
    "2:settle",
    ...(v2 ? ["2:seen"] : []),
    "2:credit",
    "2:notify",
    "2:queue",
    "3:seen",
    "3:entries.includes",
    "3:credit",
    "3:entries.push",
    "4:notify",
    "4:queue",
  ];
  const messages = [
    "P0->>P1",
    "P1->>P1",
    "P1-->>P0",
    "P1->>P2",
    "P1-->>P0",
    "P0->>P3",
    ...(v2
      ? [
          "P3->>P4",
          "P3->>P3",
          "P3-->>P0",
          "P3->>P5",
          "P3->>P6",
          "P3->>P3",
          "P3->>P7",
          "P3-->>P0",
          "P0->>P8",
          "P8->>P9",
          "P8-->>P0",
          "P0->>P10",
          "P10->>P11",
          "P0->>P12",
          "P12-->>P0",
          "P0->>P13",
          "P13-->>P0",
        ]
      : [
          "P3->>P4",
          "P3->>P5",
          "P3->>P3",
          "P3->>P6",
          "P3-->>P0",
          "P0->>P7",
          "P7->>P8",
          "P7-->>P0",
          "P0->>P9",
          "P9->>P10",
          "P0->>P11",
          "P11-->>P0",
          "P0->>P12",
          "P12-->>P0",
        ]),
  ];
  const edges = [
    "0 next 1",
    "1 yes 2",
    "1 no 3",
    "3 next 4",
    "5 next 6",
    "6 next 7",
    ...(v2
      ? [
          "7 yes 8",
          "7 no 9",
          "9 next 10",
          "10 error 11",
          "10 next 13",
          "11 next 12",
          "12 next 13",
          "14 next 15",
          "15 next 16",
          "17 next 18",
          "19 next 20",
          "21 next 22",
        ]
      : [
          "7 error 8",
          "7 next 10",
          "8 next 9",
          "9 next 10",
          "11 next 12",
          "12 next 13",
          "14 next 15",
          "16 next 17",
          "18 next 19",
        ]),
  ];
  const spec: ExpectedExport = {
    nodes: rows.map((r, i) => {
      const [where, , kind] = r.split(" ");
      const [file, line] = where.split(":");
      return `${i + 1} ${kind} F${file} L${line}`;
    }),
    messages,
    edges: edges.map((e) => {
      const [a, label, b] = e.split(" ");
      return `N${a} -->|${label}| N${b}`;
    }),
    lanes: participants.map((_, i) => `P${i}`),
    sequenceWidth: v2 ? 2630 : 2450,
    height: v2 ? 1564 : 1372,
  };
  return {
    spec,
    participants,
    edges,
    check(report: Implementation) {
      assert.deepEqual(
        report.files.map((f) => f.path),
        ["entry.mjs", "service.mjs", "store.mjs", "notify.mjs"],
      );
      assert.deepEqual(report.gaps, []);
      assert.deepEqual(
        report.actions.map(
          (a) => `${a.file + 1}:${a.line} ${a.from} ${a.kind} ${a.to}`,
        ),
        rows,
      );
    },
  };
}
