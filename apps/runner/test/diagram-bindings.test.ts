import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { flowLinks, sequenceLayout } from "@corax/protocol";
import { analyzeSource } from "../src/orchestration/source-analysis.js";
import { locate, snapshot } from "../src/orchestration/implementation.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import { openFixture } from "./fixtures/runner-server.js";

test("bound callback guards, local initializers and implicit returns retain their exact source rows", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const path = "payment.ts";
  const file = join(f.workspace, path);
  const code = `export const callback = async (id: string) => {
  const exists = await seen(id);
  if (exists) return false;
  try { const result = await credit(id); return result; }
  catch (error) { throw error; }
};
const send = async (id: string) =>
  await notify(id),
  key = (id: string) => id;
const audit = function internal() { return record(); };`;
  writeFileSync(file, code);
  const inputs = new ApprovedFiles(f.workspace);
  const report = snapshot(
    inputs,
    "s",
    { id: "t", status: "completed", files: new Map() },
    [path],
  );
  assert.deepEqual(report.gaps, []);
  const rows = report.actions;
  assert.deepEqual(
    rows.map((r) => `${r.line} ${r.from} ${r.kind} ${r.to}`),
    [
      "1 module entry callback",
      "2 callback await seen",
      "3 callback condition exists",
      "3 callback return unknown",
      "4 callback await credit",
      "4 callback return result",
      "5 callback catch error",
      "5 callback throw error",
      "7 module entry send",
      "8 send await notify",
      "8 send return unknown",
      "9 module entry key",
      "9 key return id",
      "10 module entry audit",
      "10 audit call record",
      "10 audit return record",
    ],
  );
  assert.deepEqual(
    flowLinks(rows).map(({ start, label, end }) => [start, label, end]),
    [
      [0, "next", 1],
      [1, "next", 2],
      [2, "yes", 3],
      [2, "no", 4],
      [4, "error", 6],
      [4, "next", 5],
      [6, "next", 7],
      [8, "next", 9],
      [9, "next", 10],
      [11, "next", 12],
      [13, "next", 14],
      [14, "next", 15],
    ],
  );
  const seq = sequenceLayout(rows);
  assert.deepEqual(seq.messages[10], {
    from: seq.names.indexOf("send"),
    to: 0,
    reply: true,
  });
  for (const [i, row] of rows.entries())
    assert.equal(locate(inputs, report, i), code.split("\n")[row.line - 1]);
  writeFileSync(file, code.replace("seen(id)", "other(id)"));
  assert.throws(() => locate(inputs, report, 1), /source_stale/);
});

test("declaring nested or unbound callbacks never inserts their bodies into the parent path", () => {
  let partial = 0;
  const rows = analyzeSource(
    `const outer = () => {
    const helper = () => hidden();
    const items = collect(() => hiddenToo());
    return done(items);
  };
  const {bad} = () => ambiguous();`,
    0,
    "example.js",
    () => partial++,
  );
  assert(partial > 0);
  assert.deepEqual(
    rows.map((a) => a.to),
    ["outer", "collect", "done", "done"],
  );
  assert.throws(
    () =>
      analyzeSource(
        Array.from({ length: 91 }, (_, i) => `const f${i} = () => 1;`).join(
          "\n",
        ),
        0,
        "a.js",
      ),
    /source_limit/,
  );
});
