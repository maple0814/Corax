import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { checksum } from "../../src/workspace/approved-files.js";
import { reopenMermaid } from "./mermaid-reopen.js";
import { svgConnections } from "./svg-connections.js";

// Independent expectations for the fixed V2 fixture, not a second projection
// of the stored graph. Only the explicit macOS check invokes external tools.
const nodes = [
  "1 entry F1 L1",
  "2 call F1 L2",
  "3 condition F1 L2",
  "4 throw F1 L2",
  "5 call F1 L3",
  "6 condition F1 L3",
  "7 return F1 L3",
  "8 call F1 L4",
  "9 await F1 L5",
  "10 catch F1 L5",
  "11 call F1 L5",
  "12 return F1 L6",
];
const messages = [
  "P0->>P1",
  "P1->>P2",
  "P1->>P1",
  "P1-->>P0",
  "P1->>P3",
  "P1->>P1",
  "P1-->>P0",
  "P1->>P4",
  "P1->>P5",
  "P1->>P1",
  "P1->>P6",
  "P1-->>P0",
];
const edges = [
  "N0 -->|next| N1",
  "N1 -->|next| N2",
  "N2 -->|yes| N3",
  "N2 -->|no| N4",
  "N4 -->|next| N5",
  "N5 -->|yes| N6",
  "N5 -->|no| N7",
  "N7 -->|next| N8",
  "N8 -->|error| N9",
  "N8 -->|next| N11",
  "N9 -->|next| N10",
  "N10 -->|next| N11",
];
const lanes = ["P0", "P1", "P2", "P3", "P4", "P5", "P6"];

export type ExpectedExport = {
  nodes: string[];
  messages: string[];
  edges: string[];
  lanes: string[];
  sequenceWidth: number;
  flowWidth?: number;
  height: number;
};
const singleFile: ExpectedExport = {
  nodes,
  messages,
  edges,
  lanes,
  sequenceWidth: 1370,
  height: 860,
};

export function verifyStaticSvg(body: string) {
  assert(
    body.length < 32768 &&
      body.startsWith('<svg xmlns="http://www.w3.org/2000/svg" ') &&
      body.endsWith("</svg>"),
  );
  const content = body
    .replace('xmlns="http://www.w3.org/2000/svg"', "")
    .replaceAll('marker-end="url(#tip)"', "");
  assert(
    !/[&\\]|url\s*\(|href|style|\bon\w+\s*=|:|<(?!\/?(?:svg|rect|text|defs|marker|path)(?:[ >]|$))/i.test(
      content,
    ),
  );
}

export function reopenExport(
  path: string,
  view: "flow" | "sequence",
  format: "svg" | "mmd",
  spec: ExpectedExport = singleFile,
) {
  const { nodes, messages, edges, lanes } = spec;
  const body = readFileSync(path, "utf8");
  const receipt = JSON.parse(readFileSync(path + ".receipt", "utf8"));
  assert.equal(receipt.status, "created");
  assert.equal(receipt.owner, "user_data");
  assert.equal(receipt.locator, basename(path));
  assert.equal(receipt.sha256, checksum(body));
  assert(
    !/payment|ledger|callback|notify|script|href|file:|Users|signature|entries|credit|queue|settle|duplicate|untested|\.mjs/.test(
      body,
    ),
  );
  const sequence = view === "sequence";
  if (format === "mmd") {
    const expected = sequence
      ? [
          "sequenceDiagram",
          ...lanes.map((p) => "participant " + p),
          ...messages.map((m, i) => `${m}: ${nodes[i]}`),
        ]
      : [
          "flowchart TD",
          ...nodes.map((n, i) =>
            n.includes(" condition ") ? `N${i}{${n}}` : `N${i}[${n}]`,
          ),
          ...edges,
        ];
    assert.deepEqual(body.split("\n"), expected);
    reopenMermaid(body, view, spec);
    return;
  }
  verifyStaticSvg(body);
  assert.deepEqual(svgConnections(body, view), sequence ? messages : edges);
  const labels = Array.from(
    body.matchAll(/<text [^>]+>([^<]+)<\/text>/g),
    (m) => m[1],
  );
  assert.deepEqual(
    labels,
    sequence
      ? [...lanes, ...nodes]
      : [...edges.map((e) => e.split("|")[1]), ...nodes],
  );
  if (process.env.CORAX_VERIFY_SVG !== "1") return;
  assert.equal(process.platform, "darwin");
  const run = (file: string, args: string[]) => {
    const result = spawnSync(file, args, {
      input: body,
      cwd: dirname(path),
      env: { LANG: "C", PATH: "/usr/bin:/bin" },
      timeout: 5000,
      maxBuffer: 2 * 1024 * 1024,
    });
    assert.equal(result.status, 0, "offline_renderer_unavailable_or_failed");
    return result.stdout;
  };
  run("/usr/bin/xmllint", ["--nonet", "--noout", "-"]);
  const png = run("/opt/homebrew/bin/rsvg-convert", ["--format", "png", "-"]);
  assert(
    png.length > 1024 &&
      png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
  );
  assert.equal(
    png.readUInt32BE(16),
    sequence ? spec.sequenceWidth : (spec.flowWidth ?? 555),
  );
  assert.equal(png.readUInt32BE(20), spec.height);
  console.log(
    "offline SVG reopened",
    view,
    png.readUInt32BE(16),
    png.readUInt32BE(20),
  );
}
