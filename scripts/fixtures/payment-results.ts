import assert from "node:assert/strict";
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isContextAudit, isImplementation } from "@corax/protocol";
import { checksum } from "../../apps/runner/src/workspace/approved-files.js";
import { paymentExpectations } from "../../apps/runner/test/fixtures/payment-expectations.js";
import { paymentFiles } from "../../apps/runner/test/fixtures/payment-files.js";
import { reopenExport } from "../../apps/runner/test/fixtures/diagram-reopen.js";

function regular(path: string) {
  const entry = lstatSync(path);
  assert(
    entry.isFile() &&
      entry.nlink === 1 &&
      entry.size > 0 &&
      realpathSync(path) === path,
  );
  return entry;
}
export function exportsAt(database: string) {
  regular(database);
  const names = readdirSync(dirname(database)).filter((name) =>
    name.startsWith("report-"),
  );
  const files = names.filter((name) =>
    /^report-[a-f0-9-]{36}\.(svg|mmd)$/.test(name),
  );
  assert.deepEqual(
    names.sort(),
    files.flatMap((name) => [name, name + ".receipt"]).sort(),
  );
  return files.sort();
}

// Inspect only the newly created probe database after desktop shutdown. Match
// each export to the version present when the window requested it.
export function verifyPaymentResults(
  database: string,
  selected: string[],
  resumed: boolean,
) {
  const paths = exportsAt(database);
  assert.equal(paths.length, 8);
  assert.deepEqual([...selected].sort(), paths);
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const events = db
      .prepare(
        `SELECT seq,session_id,thread_id,turn_id,type,payload_json FROM event ORDER BY seq LIMIT 256`,
      )
      .all();
    assert(events.length < 256);
    const of = (type: string) => events.filter((e) => e.type === type);
    const versions = of("diagram.created"),
      reviews = of("diagram.reviewed"),
      questions = of("message.created"),
      starts = of("turn.started");
    for (const rows of [
      questions,
      of("turn.starting"),
      starts,
      of("turn.completed"),
      versions,
      reviews,
    ])
      assert.equal(rows.length, 2);
    assert.equal(new Set(events.map((e) => e.session_id)).size, 1);
    assert.equal(new Set(events.map((e) => e.thread_id)).size, 1);
    assert.notEqual(starts[0].turn_id, starts[1].turn_id);
    assert.equal(of("session.started").length, 1);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM conversation").get()?.n,
      1,
    );
    for (const [i, start] of starts.entries()) {
      const cold = resumed && i === 1;
      const binding = JSON.parse(String(start.payload_json));
      assert.equal(binding.model, i === 0 ? "fixture" : "fixture-next");
      assert.equal(binding.nativeThread, cold ? "payment-return" : "main");
      const audit: unknown = JSON.parse(
        String(of("turn.starting")[i].payload_json),
      ).context;
      assert(isContextAudit(audit));
      assert.equal(
        audit.historyThroughSeq,
        cold ? of("turn.completed")[0].seq : 0,
      );
      const history = audit.fragments.find((f) => f.source === "history");
      assert.equal(
        history?.bytes,
        cold
          ? Buffer.byteLength(
              "User: 请核对支付回调的实现。\nAssistant: 请核对首次入账与重复回调。",
            )
          : 0,
      );
      assert.equal(history?.truncated, false);
      console.log("payment route verified", {
        turn: start.turn_id,
        model: binding.model,
        nativeThread: binding.nativeThread,
        through: audit.historyThroughSeq,
        historyBytes: history.bytes,
      });
    }
    for (const [i, e] of versions.entries()) {
      const report: unknown = JSON.parse(String(e.payload_json));
      assert(
        isImplementation(report) &&
          report.sessionId === e.session_id &&
          report.basis === starts[i].turn_id &&
          report.source === "native",
      );
      const v2 = i === 1,
        expected = paymentExpectations(v2);
      expected.check(report);
      assert.deepEqual(
        report.files.map((f) => f.digest),
        Object.values(paymentFiles(v2)).slice(0, 4).map(checksum),
      );
      assert(report.tests !== "unknown" && report.tests.length === 1);
      const test = report.tests[0];
      assert.equal(test.exitCode, v2 ? 0 : 1);
      assert.equal(test.path, "payment.test.mjs");
      const receipt = of("activity.updated").find(
        (a) => a.seq === test.seq && a.turn_id === report.basis,
      );
      assert(receipt && Number(receipt.seq) < Number(e.seq));
      const activity = JSON.parse(String(receipt.payload_json));
      assert.equal(activity.exitCode, test.exitCode);
      assert.equal(activity.command, "node --test payment.test.mjs");
      assert.deepEqual(JSON.parse(String(reviews[i].payload_json)), {
        id: report.id,
        node: v2 ? 7 : 6,
        decision: v2 ? "accepted" : "missing",
      });
      assert(Number(e.seq) < Number(reviews[i].seq));
      if (!v2) {
        const second = questions[1];
        assert(
          Number(reviews[0].seq) < Number(second.seq) &&
            Number(second.seq) < Number(starts[1].seq),
        );
        const message = JSON.parse(String(second.payload_json));
        assert.equal(message.role, "user");
        assert.equal(
          message.text,
          `我在图中标记了这处遗漏。请核对实现并补上缺失的逻辑。 · 实现版本 ${report.createdAt} · ${report.id.slice(0, 12)} · service.mjs:5 · settle · ${report.files[1].digest.slice(0, 12)} · #7\n重复回调不能重复记账`,
        );
        console.log("payment feedback verified", {
          review: reviews[0].seq,
          message: second.seq,
          started: starts[1].seq,
        });
      }
      const outputs = new Set<string>();
      for (const name of paths) {
        // Use the order of observed UI receipts, never infer a view from the file under test.
        const index = selected.indexOf(name);
        if (Math.floor(index / 4) !== i) continue;
        const path = join(dirname(database), name);
        assert(
          regular(path).size < 32768 && regular(path + ".receipt").size < 8192,
        );
        const format = index % 2 === 0 ? "mmd" : "svg";
        assert(name.endsWith("." + format));
        const view = index % 4 < 2 ? "sequence" : "flow";
        reopenExport(path, view, format, expected.spec);
        outputs.add(view + format);
      }
      assert.equal(outputs.size, 4);
      console.log("payment verified", v2 ? "V2" : "V1", {
        turn: report.basis,
        test: test.seq,
        diagram: e.seq,
        review: reviews[i].seq,
        nodes: report.actions.length,
        edges: expected.edges.length,
        lanes: expected.participants.length,
        exports: outputs.size,
      });
    }
  } finally {
    db.close();
  }
}
