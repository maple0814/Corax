import test from "node:test";
import assert from "node:assert/strict";
import type { Implementation, CoraxEvent } from "@corax/protocol";
import { changes } from "../src/features/workbench/diagram-changes.js";
import { diagramExportText } from "../src/features/workbench/diagram-export-receipt.js";
import { translate } from "../src/i18n/index.js";
import type { Text } from "../src/app/workbench.js";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
const at = "2026-12-23T01:02:03.000Z";
const zh: Text = (k) => translate("zh-CN", k);
const en: Text = (k) => translate("en-US", k);
function version(id: string, ...calls: string[]): Implementation {
  return {
    id,
    sessionId: "s",
    version: 1,
    createdAt: at,
    basis: "turn",
    status: "completed",
    source: "native",
    tests: "unknown",
    retries: 0,
    changes: 0,
    gaps: [],
    files: [
      {
        path: "callback.ts",
        digest: "a".repeat(64),
        step: null,
        evidence: null,
      },
    ],
    actions: calls.map((to, i) => ({
      kind: "call",
      file: 0,
      depth: 0,
      from: "handler",
      to,
      line: i + 1,
    })),
  };
}

test("adjacent versions never infer additions or removals across a replaced source directory", () => {
  const before = version("a", "credit"),
    after = version("b", "verify", "credit");
  for (const r of [before, after])
    r.files[0] = {
      ...r.files[0],
      path: "src/pay/callback.ts",
      directoryDigest: "a".repeat(64),
    };
  assert.match(
    changes(before, after, en),
    /\+ src\/pay\/callback.ts:1.*verify/,
  );
  after.files[0].directoryDigest = "b".repeat(64);
  for (const t of [zh, en])
    assert.equal(
      changes(before, after, t),
      `src/pay/callback.ts · ${t("diagramDirectoryChanged")}`,
    );
});

test("a native receipt between two manual selections is not a deletion and re-addition", () => {
  const a = version("a", "credit");
  const b = version("b");
  b.files = [];
  b.changes = 1;
  b.gaps = ["source_empty"];
  const c = version("c", "credit", "notify");
  const left = changes(a, b, zh);
  const right = changes(b, c, en);
  assert.match(left, /callback.ts.*仅上一版/);
  assert.match(right, /callback.ts.*only in the current version/);
  assert.doesNotMatch(left + right, /[−+]|credit|notify/);
  assert.match(changes(b, b, zh), /没有可比较的静态节点/);
  const other = structuredClone(c);
  other.files[0].path = "another.ts";
  const switched = changes(a, other, en);
  assert.match(switched, /callback.ts.*only in the previous version/);
  assert.match(switched, /another.ts.*only in the current version/);
  assert.doesNotMatch(switched, /[−+]/);
});

test("an unparsed file does not hide valid changes in a sibling or prove removal", () => {
  const before = version("a", "credit");
  const after = version("b");
  after.gaps = ["source_empty"];
  assert.match(changes(before, after, en), /^− callback.ts:1.*credit/);
  for (const report of [before, after])
    report.files.push({ ...report.files[0], path: "shared.ts" });
  const call = { ...before.actions[0], file: 1, to: "prepare" };
  before.actions.push(call);
  after.actions.push(call, { ...call, to: "commit" });
  for (const gap of [
    "source_invalid",
    "source_limit",
    "source_partial",
  ] as const) {
    after.gaps = [gap];
    const diff = changes(before, after, zh);
    assert.match(diff, /callback.ts.*无法比较/);
    assert.match(diff, /\+ shared.ts:1.*commit/);
    assert.doesNotMatch(diff, /credit/);
    assert.doesNotMatch(changes(after, before, en), /credit/);
  }
  after.files.shift();
  after.actions = after.actions.map((a) => ({ ...a, file: 0 }));
  after.gaps = ["source_missing"];
  assert.match(changes(before, after, zh), /callback.ts.*仅上一版/);
});

test("diagram comparison detects reordered calls and nested branches but ignores line-only moves", () => {
  const a = version("a", "verify", "credit", "notify"),
    b = version("b", "credit", "verify", "notify");
  const moved = changes(a, b, zh);
  assert.match(moved, /− callback.ts:[12].*调用.*handler.*(credit|verify)/);
  assert.match(moved, /\+ callback.ts:[12].*调用.*handler.*(credit|verify)/);
  assert.doesNotMatch(moved, /notify/);
  const more = version("c", "verify", "credit", "credit", "notify");
  assert.match(changes(a, more, en), /^\+ callback.ts:3.*Call.*credit$/);
  for (const row of b.actions) row.line += 10;
  const offset = structuredClone(b);
  offset.actions[0].line = 1;
  assert.equal(changes(offset, b, en), "");
  offset.actions[0].depth = 1;
  assert.match(changes(offset, b, en), /credit/);
});

test("compare the error edge even for identical calls and handlers, ignoring file offsets", () => {
  const first = version(
    "v1",
    "charge",
    "save",
    "e",
    "recover",
    "e",
    "fallback",
  );
  for (const i of [2, 4]) {
    first.actions[i].kind = "catch";
    first.actions[i + 1].depth = 1;
  }
  first.actions[0].trap = first.actions[1].trap = 2;
  const unguarded = structuredClone(first);
  delete unguarded.actions[0].trap;
  const lost = changes(first, unguarded, zh);
  assert.match(lost, /^− callback.ts:1.*charge.*异常.*捕获 e .*callback.ts:3/);
  assert.doesNotMatch(lost, /save|\+/);

  const moved = structuredClone(first);
  moved.actions[0].trap = 4;
  const diff = changes(first, moved, en);
  assert.match(
    diff,
    /^− .*charge.*Error.*Catch e .*callback.ts:3.*\n\+ .*charge.*Error.*Catch e .*callback.ts:5/,
  );
  assert.doesNotMatch(diff, /save/);

  for (const r of [first, moved])
    r.files.push({ ...r.files[0], path: "other.ts" });
  const extra = { ...first.actions[3], file: 1 };
  first.actions.push(extra);
  moved.actions.unshift(extra);
  moved.actions[1].trap = moved.actions[2].trap = 3;
  moved.actions[3].line += 10;
  assert.equal(changes(first, moved, zh), "");
});

test("a change from AND to OR reveals different branch targets even with identical symbols and lines", () => {
  const first = version("a", "ready", "check", "check", "pay", "finish");
  const [left, , right, pay] = first.actions;
  left.kind = right.kind = "condition";
  left.shortcut = { when: "no", mode: "result", offset: 2 };
  pay.depth = 1;
  const next = structuredClone(first);
  next.actions[0].shortcut!.when = "yes";
  const diff = changes(first, next, zh);
  assert.match(diff, /− .*ready.*否 → 调用 finish .*callback.ts:5/);
  assert.match(diff, /\+ .*ready.*是 → 调用 pay .*callback.ts:4/);
  assert.match(changes(first, next, en), /Yes → Call pay/);
  const shifted = structuredClone(first);
  shifted.files.push({ ...shifted.files[0], path: "extra.ts" });
  shifted.actions.unshift({ ...pay, file: 1, depth: 0 });
  for (const row of shifted.actions) row.line += 10;
  assert.doesNotMatch(changes(first, shifted, zh), /callback/);
});

test("text and version comparisons distinguish a pending return from a catch or an immediate reply", () => {
  const saved = version(
    "early",
    "check",
    "value",
    "unknown",
    "release",
    "unknown",
  );
  const [check, result, cleanup, release, done] = saved.actions;
  check.trap = result.trap = 2;
  result.kind = "return";
  cleanup.kind = "finally";
  release.depth = 1;
  done.kind = "resume";
  const prior = structuredClone(saved);
  delete prior.actions[1].trap;
  assert.match(changes(prior, saved, zh), /返回前清理 → 进入清理/);
  assert.match(changes(saved, prior, en), /Before return → Finally/);
  const text = diagramExportText(saved, "flow", zh)!;
  assert.match(text, /异常 → #3/);
  assert.match(text, /返回前清理 → #3/);
  const sequence = diagramExportText(saved, "sequence", en)!;
  assert.match(sequence, /Return · F1 L2 · P0 -->> P0/);
  assert.match(sequence, /Resume after cleanup · F1 L5 · P0 -->> P3/);
  assert.doesNotMatch(text + sequence, /handler|check|release|callback/);
});

function replay() {
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
    threadId: "thread",
  };
  let seq = 0;
  function apply(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    sessionId = "s",
  ) {
    seq++;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        eventId: "e" + seq,
        seq,
        sessionId,
        threadId: "thread",
        occurredAt: at,
        type,
        payload,
      },
    });
  }
  return { apply, current: () => state };
}

test("review replay stays on its original diagram after a version revert", () => {
  const { apply, current } = replay();
  apply("diagram.created", version("v1", "credit"));
  apply("diagram.reviewed", { id: "v1", node: 0, decision: "missing" });
  apply("diagram.created", version("v2", "has", "credit"));
  apply("diagram.reviewed", { id: "v2", node: 0, decision: "accepted" });
  apply("diagram.created", version("v3", "credit"));
  apply("diagram.reviewed", { id: "v3", node: 1, decision: "accepted" });
  const state = current();
  assert.deepEqual(
    state.implementations?.map((x) => x.id),
    ["v1", "v2", "v3"],
  );
  assert.deepEqual(state.opinions, [
    { id: "v1", node: 0, decision: "missing" },
    { id: "v2", node: 0, decision: "accepted" },
  ]);
});

test("evicted and replaced reports cannot lend their feedback to a reused id", () => {
  for (const count of [31, 32]) {
    const { apply, current } = replay();
    apply("diagram.created", version("first", "charge"));
    apply("diagram.reviewed", { id: "first", node: 0, decision: "accepted" });
    for (let i = 0; i < count; i++)
      apply("diagram.created", version(`v${i}`, "charge"));
    const other = { id: "v1", node: 0, decision: "missing" };
    apply("diagram.reviewed", other);
    assert.equal(current().opinions?.length, count === 31 ? 2 : 1);
    apply("diagram.created", version("first", "refund"));
    assert.equal(current().implementations?.length, 32);
    assert.deepEqual(current().opinions, [other]);
  }
});

test("only the last saved decision on an unambiguous session, report and node survives", () => {
  const { apply, current } = replay();
  const first = { id: "v1", node: 0, decision: "accepted" };
  const second = { ...first, node: 1 };
  apply("diagram.created", version("v1", "charge", "save"));
  apply("diagram.reviewed", first);
  apply("diagram.reviewed", second);
  const revision = { ...first, decision: "missing" };
  apply("diagram.reviewed", revision);
  apply("diagram.reviewed", first, "other");
  apply("diagram.reviewed", { ...first, decision: "unknown" });
  assert.deepEqual(current().opinions, [second, revision]);
  apply("diagram.created", version("v1", "refund"));
  apply("diagram.reviewed", first);
  apply("diagram.reviewed", second);
  assert.deepEqual(current().opinions, []);
});
