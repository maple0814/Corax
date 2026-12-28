import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { CodexAppServer } from "../src/codex/app-server.js";
import { prefix, separator } from "../src/security/history-visibility.js";
import {
  ColdFailure,
  coldModels,
  type ColdReason,
} from "../../../scripts/fixtures/local-cold-contract.js";
import { observeLocalCold } from "../../../scripts/fixtures/local-cold-observer.js";
import { roundtripRequests } from "../../../scripts/fixtures/local-cold-roundtrip.js";
import {
  workflowHeader,
  workflowQuestions,
} from "../../../scripts/fixtures/workflow-cold-request.js";

test("workflow recall rejects changed, duplicated or untrusted history before a native send", () => {
  const codex = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const facts = JSON.stringify({ runId: "one", status: "completed" });
  const expected = createHash("sha256").update(facts).digest("hex");
  const history = `User: ${workflowQuestions[0]}${workflowHeader}${facts}`;
  for (const ref of [
    { history: history.replace("completed", "failed") },
    { history: history + workflowHeader + facts },
    { history, agents: "more" },
    { history: `Assistant: note\n${history}` },
  ]) {
    const failures: ColdReason[] = [];
    const observer = observeLocalCold(
      codex,
      "resume",
      (r) => failures.push(r),
      "workflow",
      expected,
    );
    try {
      const text =
        prefix +
        JSON.stringify({ workspace: "workspace", ...ref }) +
        separator +
        workflowQuestions[1];
      assert.throws(
        () => observer.input("thread", text, coldModels[1]),
        ColdFailure,
      );
      assert.deepEqual(failures, ["input"]);
      assert.equal(observer.snapshot().turns, 0);
    } finally {
      observer.close();
    }
  }
  const observer = observeLocalCold(codex, "reopen", () => {}, "workflow");
  try {
    for (const method of ["thread/start", "turn/start"])
      assert.throws(
        () => codex.emit("requestMethod", { version: 1, method }),
        ColdFailure,
      );
  } finally {
    observer.close();
  }
});

const marker = "COLD_" + "a".repeat(32);
test("return refuses the wrong model, extra sources, or changed public messages before sending", () => {
  const codex = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const second = "COLD_" + "b".repeat(32);
  const [a, b, question] = roundtripRequests(marker, second);
  const firstRound = `User: ${a.text}\nAssistant: RECORDED`;
  const nextRound = `User: ${b.text}\nAssistant: ${marker}`;
  const history = firstRound + "\n" + nextRound;
  const ref = { workspace: "workspace", history };
  for (const [model, reference, request] of [
    [coldModels[1], ref, question.text],
    [coldModels[0], { ...ref, workspace: "other" }, question.text],
    [coldModels[0], { ...ref, agents: "more" }, question.text],
    [coldModels[0], { ...ref, history: firstRound }, question.text],
    [
      coldModels[0],
      { ...ref, history: history + "\n" + nextRound },
      question.text,
    ],
    [
      coldModels[0],
      { ...ref, history: nextRound + "\n" + firstRound },
      question.text,
    ],
    [
      coldModels[0],
      { ...ref, history: history.replace("RECORDED", "OTHER") },
      question.text,
    ],
    [coldModels[0], ref, question.text + second],
  ] as const) {
    const failures: ColdReason[] = [];
    const observer = observeLocalCold(
      codex,
      "return",
      (r) => failures.push(r),
      "roundtrip",
      question.expectedDigest,
    );
    try {
      const text = prefix + JSON.stringify(reference) + separator + request;
      assert.throws(() => observer.input("thread", text, model), ColdFailure);
      assert.deepEqual(failures, ["input"]);
      assert.equal(observer.snapshot().turns, 0);
    } finally {
      observer.close();
    }
  }
});
test("cold observation requires the saved assistant answer and binds echoes to the accepted thread, turn and outgoing text", () => {
  const codex = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const failures: ColdReason[] = [];
  const observer = observeLocalCold(codex, "resume", (reason) =>
    failures.push(reason),
  );
  const encoded = (history: string) =>
    prefix + JSON.stringify({ history }) + separator + "Recall the reference";
  try {
    assert.throws(
      () =>
        observer.input(
          "thread",
          encoded(`User: Reply RECORDED and remember ${marker}`),
        ),
      (error) => error instanceof ColdFailure && error.reason === "input",
    );
  } finally {
    observer.close();
  }
  const next = observeLocalCold(codex, "resume", (reason) =>
    failures.push(reason),
  );
  const text = encoded(`User: Remember ${marker}\nAssistant: RECORDED`);
  try {
    next.input("thread", text);
    next.accept("thread", "turn");
    codex.emit("notification", {
      method: "turn/started",
      params: { threadId: "thread", turn: { id: "turn" } },
    });
    const user = { type: "userMessage", content: [{ type: "text", text }] };
    codex.emit("notification", {
      method: "item/started",
      params: { threadId: "thread", turnId: "wrong", item: user },
    });
    assert.equal(next.snapshot().echoes, 0);
    codex.emit("notification", {
      method: "item/started",
      params: { threadId: "thread", turnId: "turn", item: user },
    });
    assert.equal(next.snapshot().echoes, 1);
    assert.equal(next.snapshot().priorAnswerInputs, 1);
    codex.emit("notification", {
      method: "item/started",
      params: {
        threadId: "thread",
        turnId: "turn",
        item: { type: "commandExecution" },
      },
    });
    assert.deepEqual(failures, ["input", "protocol", "tool"]);
  } finally {
    next.close();
  }
  assert.deepEqual(codex.eventNames(), []);
});

test("F1 rejects extra history, recolored interruptions, unplanned calls and read-only reopen sends", () => {
  const codex = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const history = "User: check\nAssistant: [turn.interrupted]\nBLUE";
  const digest = createHash("sha256")
    .update(JSON.stringify(["continue", history]))
    .digest("hex");
  const prompt = (h: string) =>
    prefix +
    JSON.stringify({ workspace: "workspace", history: h }) +
    separator +
    "continue";
  for (const stage of ["resume", "reopen"] as const) {
    const observer = observeLocalCold(codex, stage, () => {}, "f1", digest);
    try {
      for (const h of [
        history + "\nUser: OTHER_MARK",
        history.replace("[turn.interrupted]", "[unfinished response]"),
        history.replace("BLUE", ""),
      ])
        assert.throws(
          () => observer.input("thread", prompt(h), coldModels[0]),
          ColdFailure,
        );
      if (stage === "reopen")
        assert.throws(
          () => observer.input("thread", prompt(history), coldModels[0]),
          ColdFailure,
        );
      for (const method of [
        "thread/list",
        "thread/read",
        "thread/resume",
        "turn/interrupt",
        "turn/steer",
      ])
        assert.throws(
          () => codex.emit("requestMethod", { version: 1, method }),
          ColdFailure,
        );
      assert.equal(observer.snapshot().inputs, 0);
    } finally {
      observer.close();
    }
  }
  assert.deepEqual(codex.eventNames(), []);
});
