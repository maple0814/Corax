import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import { createContextSnapshot } from "../src/context/context-snapshot.js";
import { createDevInstance } from "../src/isolation/manifest.js";
import {
  SqliteStore,
  workspaceDatabasePath,
} from "../src/persistence/sqlite-store.js";
import { startRunnerServer } from "../src/server/index.js";
import type { Session } from "../src/server/session-state.js";
import { TurnService } from "../src/server/turn-service.js";
import {
  FakeCodex,
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";

function gate() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

for (const outcome of ["resolve", "reject"] as const) {
  test(`turn/start ${outcome} after process exit cannot overwrite the failed session`, async () => {
    const fixture = await openFixture();
    const rpc = gate();
    try {
      const session = await sendCommand(fixture, "create", {
        type: "session.create",
      });
      const sessionId = session.sessionId!;
      fixture.codex.turnStartGate = rpc.pending.then(() => {
        if (outcome === "reject") throw new Error("late failure");
      });
      const started = waitForMessage(
        fixture.socket,
        (frame) => (frame.event as CoraxEvent)?.type === "turn.starting",
      );
      const result = sendCommand(fixture, "send", {
        type: "turn.send",
        sessionId,
        text: "go",
      });
      await started;
      fixture.codex.emit("exit", { code: 23 });
      rpc.release();
      const reply = await result;
      assert.equal(reply.error?.code, "codex_process_exited");
      const status = await sendCommand(fixture, "status", {
        type: "session.status",
        sessionId,
      });
      assert.equal(status.status, "failed");
      const replay = await sendCommand(fixture, "history", {
        type: "session.replay",
        sessionId,
        lastSeq: 0,
      });
      const events = (replay as { events?: CoraxEvent[] }).events;
      assert.equal(events?.at(-1)?.type, "runner.exited");
      assert.equal(events?.at(-2)?.payload.status, "failed");
      assert.equal(fixture.codex.turnStarts, 1);
    } finally {
      rpc.release();
      await fixture.close();
    }
  });
}

test(
  "a thread/start response after exit cannot create a phantom conversation",
  { timeout: 5000 },
  async () => {
    const fixture = await openFixture();
    const entered = gate();
    const rpc = gate();
    try {
      fixture.codex.startThread = async () => {
        entered.release();
        await rpc.pending;
        return { id: "late-thread", raw: {} };
      };
      const result = sendCommand(fixture, "create", { type: "session.create" });
      await entered.pending;
      fixture.codex.emit("exit", { code: 23 });
      rpc.release();
      assert.equal((await result).error?.code, "codex_process_exited");
      const history = await sendCommand(fixture, "list", {
        type: "session.list",
      });
      assert.deepEqual((history as { sessions?: unknown[] }).sessions, []);
    } finally {
      rpc.release();
      await fixture.close();
    }
  },
);

for (const outcome of ["resolve", "reject"] as const) {
  test(`a lost turn.started write cannot be reconciled as success on RPC ${outcome}`, async () => {
    const codex = new FakeCodex();
    const session: Session = {
      id: "session",
      threadId: "thread",
      status: "idle",
      workspace: tmpdir(),
      contextSnapshot: createContextSnapshot({
        workspace: tmpdir(),
        sessionId: "session",
        threadId: "thread",
      }),
    };
    let failed = false;
    const turns = new TurnService(
      codex,
      (type) => {
        if (type === "turn.started") {
          failed = true;
          throw new Error("persistence_event_append_failed");
        }
      },
      () => (failed ? "draining" : "ready"),
    );
    codex.startTurn = async (threadId) => {
      assert.throws(
        () =>
          turns.handleNotification(session, {
            method: "turn/started",
            params: { threadId, turnId: "uncommitted" },
          }),
        /persistence_event_append_failed/,
      );
      if (outcome === "reject") throw new Error("response lost");
      return { id: "uncommitted", raw: {} };
    };
    const result = await turns.start(session, "message", {
      prompt: "go",
      request: "go",
      audit: {
        version: 1,
        bytes: 2,
        tokenEstimate: 1,
        historyThroughSeq: 0,
        fragments: [],
      },
    });
    assert.equal(result.ok, false);
    assert.equal((result.error as { code: string }).code, "runner_draining");
    assert.equal(session.activeTurnId, undefined);
    assert.equal(session.status, "starting");
  });
}

test("a late start response must match the turn that already completed", async () => {
  const fixture = await openFixture();
  try {
    const { sessionId } = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(sessionId);
    fixture.codex.startTurn = async (threadId) => {
      const ids = { threadId, turnId: "actual" };
      fixture.codex.emitNotification("turn/started", ids);
      fixture.codex.emitNotification("turn/completed", {
        ...ids,
        status: "completed",
      });
      return { id: "unrelated", raw: {} };
    };
    const reply = await sendCommand(fixture, "send", {
      type: "turn.send",
      sessionId,
      text: "go",
    });
    assert.equal(reply.error?.code, "turn_state_conflict");
    const status = await sendCommand(fixture, "status", {
      type: "session.status",
      sessionId,
    });
    assert.equal(status.status, "idle");
  } finally {
    await fixture.close();
  }
});

for (const stage of ["start", "bind"] as const) {
  test(`${stage} failure preserves the original error and recovery receipt if stop rejects`, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-rollback-")));
    const listener = createServer();
    try {
      await new Promise<void>((resolve) =>
        listener.listen(0, "127.0.0.1", resolve),
      );
      const address = listener.address();
      assert.ok(address && typeof address !== "string");
      const instance = createDevInstance({
        projectRoot: root,
        workspace: root,
        coraxVersion: "0.1.0",
      });
      const codex = new FakeCodex();
      codex.failStart = stage === "start";
      codex.stop = async () => {
        codex.stopCalls++;
        throw new Error("secondary stop error");
      };
      const persistence = new SqliteStore(workspaceDatabasePath(root, root));
      const close = persistence.close.bind(persistence);
      let closed = 0;
      persistence.close = () => {
        close();
        closed++;
      };
      await assert.rejects(
        startRunnerServer({
          instance,
          codex,
          workspace: root,
          requestedPort: address.port,
          persistence,
        }),
        stage === "start" ? /fake app-server failed to start/ : /EADDRINUSE/,
      );
      assert.equal(closed, 1);
      assert.equal(codex.stopCalls, 1);
      const manifest = JSON.parse(readFileSync(instance.manifestPath, "utf8"));
      assert.equal(manifest.cleanupFailure.stage, "startup");
      assert.equal(manifest.cleanupFailure.status, "PARTIAL");
      assert.equal(
        manifest.assets.find(
          (asset: { assetType: string }) => asset.assetType === "process",
        ).status,
        stage === "start" ? "planned" : "created",
      );
      assert.doesNotMatch(JSON.stringify(manifest), /secondary stop error/);
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      rmSync(root, { recursive: true, force: true });
    }
  });
}
