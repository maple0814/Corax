import { EventEmitter } from "node:events";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  smokeReason,
  verifyTurn,
} from "../../../scripts/fixtures/smoke-turn.js";
import { CodexFailure } from "../src/codex/rpc.js";

class Probe extends EventEmitter {
  constructor(private send: (probe: Probe) => void) {
    super();
  }
  async startTurn() {
    this.send(this);
    return { id: "requested", raw: {} };
  }
  delta(delta: string, turnId = "requested", threadId = "own") {
    this.emit("notification", {
      method: "item/agentMessage/delta",
      params: { threadId, turnId, delta },
    });
  }
  end(status: unknown, codexErrorInfo?: unknown, id = "requested") {
    this.emit("notification", {
      method: "turn/completed",
      params: {
        threadId: "own",
        turn: { id, status, error: { message: "private", codexErrorInfo } },
      },
    });
  }
}
async function check(send: (p: Probe) => void) {
  const p = new Probe(send);
  try {
    return await verifyTurn(p, "own", "MARK", 50).catch(smokeReason);
  } finally {
    assert.deepEqual(p.eventNames(), []);
  }
}
test("smoke binds early notifications to the accepted turn and counts only its deltas", async () => {
  assert.equal(
    await check((p) => {
      p.end("failed", "unauthorized", "unrelated");
      p.delta("MARK", "requested", "elsewhere");
      p.delta("MA");
      p.delta("RK");
      p.end("completed");
      p.end("failed");
    }),
    2,
  );
  assert.equal(
    await check((p) => {
      p.delta("MARK", "other");
      p.delta("MARK", "requested", "wrong");
      p.end("completed");
      p.delta("MARK");
    }),
    "missing_delta",
  );
  assert.equal(
    await check((p) => {
      p.delta("other");
      p.end("completed");
    }),
    "marker_mismatch",
  );
});
test("smoke reports only a single known native variant, never free text or an ambiguous object", async () => {
  for (const [info, expected] of [
    ["usageLimitExceeded", "usageLimitExceeded"],
    [
      { responseStreamDisconnected: { detail: "private" } },
      "responseStreamDisconnected",
    ],
    [{ badRequest: {}, private: 0 }, "unclassified"],
    ["private", "unclassified"],
    [null, "unclassified"],
  ] as const) {
    assert.equal(
      await check((p) => {
        p.delta("MARK");
        p.end("failed", info);
      }),
      "turn_failed:" + expected,
    );
  }
  assert.equal(smokeReason(new Error("private")), "unclassified");
});
test("smoke distinguishes transport, rejection, timeout and terminal states and detaches listeners", async () => {
  assert.equal(await check((p) => p.end("interrupted")), "interrupted");
  assert.equal(await check((p) => p.end("private")), "invalid_terminal");
  assert.equal(
    await check(() => {
      throw new CodexFailure("codex_rpc_rejected");
    }),
    "start_rejected",
  );
  assert.equal(
    await check(() => {
      throw new Error("private");
    }),
    "start_unverified",
  );
  assert.equal(await check((p) => p.emit("exit")), "process_exited");
  assert.equal(
    await check((p) => p.end("completed", null, "other")),
    "terminal_timeout",
  );
});

test("smoke does not treat pre-ack messages as proof of startup or retry a timeout", async () => {
  assert.equal(
    await check(() => {
      throw new CodexFailure("codex_timeout");
    }),
    "start_timeout",
  );
  let starts = 0;
  const p = new Probe(() => {});
  p.startTurn = () => {
    starts++;
    p.delta("private");
    p.end("completed");
    return new Promise(() => {});
  };
  assert.equal(
    await verifyTurn(p, "own", "MARK", 25).catch(smokeReason),
    "start_timeout",
  );
  assert.equal(starts, 1);
  assert.deepEqual(p.eventNames(), []);
});
test("smoke timeout after acceptance uses only non-empty streaming text from that turn", async () => {
  assert.equal(
    await check((p) => {
      p.delta("private", "foreign");
      p.delta("private", "requested", "elsewhere");
      p.delta("");
    }),
    "terminal_timeout",
  );
  assert.equal(
    await check((p) => {
      p.delta("private");
      p.end("completed", null, "foreign");
    }),
    "terminal_timeout_after_delta",
  );
});
test("a full early buffer cannot starve the accepted turn or mislabel lost evidence as timeout", async () => {
  assert.equal(
    await check((p) => {
      for (let i = 0; i < 4; i++) p.delta("foreign", "other-" + i);
      setImmediate(() => {
        p.delta("MARK");
        p.end("completed");
      });
    }),
    1,
  );
  assert.equal(
    await check((p) => {
      for (let i = 0; i < 4; i++) p.delta("foreign", "other-" + i);
      p.delta("MARK");
      p.end("completed");
    }),
    "early_receipts_incomplete",
  );
  assert.equal(
    await check((p) => {
      p.delta("MARK");
      for (let i = 0; i < 5; i++) p.delta("foreign", "other-" + i);
      p.end("completed");
    }),
    1,
  );
});
