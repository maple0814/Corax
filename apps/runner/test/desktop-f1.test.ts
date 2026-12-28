import test from "node:test";
import assert from "node:assert/strict";
import { CodexAppServer } from "../src/codex/app-server.js";
import { prefix, separator } from "../src/security/history-visibility.js";
import {
  windowMode,
  windowContract,
  windowInputs,
  reference,
  hash,
  verifyWindowPrefix,
} from "../../../scripts/fixtures/desktop-f1-contract.js";
import { observeLocalCold } from "../../../scripts/fixtures/local-cold-observer.js";
import { ColdFailure } from "../../../scripts/fixtures/local-cold-contract.js";

const c = windowContract("a".repeat(32) + "b".repeat(32));
test("desktop F1 keeps its closed checkpoint when startup notifications precede the next message", () => {
  const identity = "device:inode";
  const original = [
    { seq: 1, type: "turn.completed" },
    { seq: 2, type: "session.started" },
  ];
  const previous = {
    checkpoint: hash(JSON.stringify([identity, original])),
    eventCount: original.length,
  };
  const events = [
    ...original,
    { seq: 3, type: "codex.notification" },
    { seq: 4, type: "codex.notification" },
    { seq: 5, type: "message.created" },
    { seq: 6, type: "turn.completed" },
  ];
  assert.equal(
    verifyWindowPrefix(identity, events, previous, 5),
    previous.checkpoint,
  );
  assert.throws(() =>
    verifyWindowPrefix(
      identity,
      [{ ...events[0], type: "turn.failed" }, ...events.slice(1)],
      previous,
      5,
    ),
  );
  assert.throws(() => verifyWindowPrefix("other:inode", events, previous, 5));
  assert.throws(() =>
    verifyWindowPrefix(identity, events.slice(1), previous, 5),
  );
  for (const eventCount of [0, -1, 1.5, 5, 7, NaN])
    assert.throws(() =>
      verifyWindowPrefix(identity, events, { ...previous, eventCount }, 5),
    );
});
test("desktop F1 requires explicit opt-in and refuses to re-use an unverified conversation as a prompt", () => {
  for (const args of [
    [],
    ["--live"],
    ["--real", "--synthetic"],
    ["--real", "--extra"],
  ])
    assert.throws(() => windowMode(["--f1-window", ...args]));
  for (const answers of [
    ["RECORDED", "BLUE", c.b],
    ["RECORDED", "BLUE other data", c.a],
    ["RECORDED", "", c.a],
    ["unrelated", "BLUE", c.a],
  ])
    assert.throws(() => reference(c, answers));
  assert.throws(() => windowInputs(c, "reopen"));
  assert.throws(() => windowInputs(c, "return", "untrusted"));
});

test("desktop restart prevents wrong carrier inputs, mixed projects and duplicate dispatch", () => {
  const history = reference(c, ["RECORDED", "BLUE BLUE ", c.a]);
  const expected = windowInputs(c, "reopen", history);
  const text = (ref: string) =>
    prefix +
    JSON.stringify({ workspace: "workspace", history: ref }) +
    separator +
    c.reopen;
  const codex = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const observed = observeLocalCold(
    codex,
    "return",
    () => {},
    "f1",
    expected,
    c.models[1],
  );
  try {
    for (const value of [
      history.replace(c.a, c.b),
      history.replace("[turn.interrupted]", ""),
      history + "\nUser: unsent draft",
      history.replace(c.rule, "other"),
    ])
      assert.throws(
        () => observed.input("carrier", text(value), c.models[1]),
        ColdFailure,
      );
    assert.throws(
      () => observed.input("carrier", text(history), c.models[0]),
      ColdFailure,
    );
    assert.equal(observed.snapshot().inputs, 0);
    observed.input("carrier", text(history), c.models[1]);
    codex.emit("requestMethod", { version: 1, method: "turn/start" });
    assert.throws(
      () => observed.input("carrier", text(history), c.models[1]),
      ColdFailure,
    );
    assert.equal(observed.snapshot().turns, 1);
  } finally {
    observed.close();
  }
  const idle = observeLocalCold(codex, "reopen", () => {}, "f1");
  try {
    for (const method of [
      "thread/start",
      "turn/start",
      "thread/list",
      "thread/read",
      "thread/resume",
    ])
      assert.throws(
        () => codex.emit("requestMethod", { version: 1, method }),
        ColdFailure,
      );
  } finally {
    idle.close();
  }
});

test("F1 reference keeps a persisted blank prelude while visible checks ignore it", () => {
  const history = reference(c, [" RECORDED", " BLUE BLUE ", " " + c.a]);
  assert.match(history, /Assistant: {2}RECORDED/);
  assert.match(history, /\[turn.interrupted\]\n BLUE BLUE /);
  assert.equal(
    windowInputs(c, "reopen", history),
    hash(JSON.stringify([c.reopen, history])),
  );
});
