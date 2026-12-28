import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type TestContext } from "node:test";
import {
  isCoraxCommandResultEnvelope,
  type CoraxCommand,
  type CoraxEvent,
} from "@corax/protocol";
import {
  NativeFailure,
  NativeHistory,
} from "../../src/codex/native-history.js";
import { workspaceDatabasePath } from "../../src/persistence/sqlite-store.js";
import {
  FakeCodex,
  startFixture,
  waitForMessage,
  sendCommand,
  type Fixture,
} from "./runner-server.js";

type Fault = "busy" | "lost" | "wrong-id" | "wrong-cwd" | "invalid" | "none";
export function harness(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-matrix-")));
  const cwd = join(root, "workspace");
  mkdirSync(cwd);
  const file = workspaceDatabasePath(root, cwd);
  const calls: string[] = [];
  let fault: Fault = "none";
  const thread = {
    id: "thread-1",
    source: "appServer",
    ephemeral: false,
    cwd,
    status: { type: "idle" },
    turns: [{ id: "turn-1", status: "completed", items: [] }],
  };
  const history = new NativeHistory(cwd, async (method) => {
    calls.push(method);
    if (method === "thread/list")
      return {
        id: 1,
        result: {
          data: [
            fault === "busy"
              ? { ...thread, status: { type: "active" } }
              : thread,
          ],
          nextCursor: null,
        },
      };
    if (method === "thread/read") return { id: 2, result: { thread } };
    if (fault === "lost") throw new Error("lost reply");
    if (fault === "invalid") throw new NativeFailure("native_invalid");
    const changed =
      fault === "wrong-cwd"
        ? { ...thread, cwd: root }
        : fault === "wrong-id"
          ? { ...thread, id: "other" }
          : thread;
    return {
      id: 3,
      result: {
        thread: changed,
        cwd,
        approvalPolicy: "on-request",
        sandbox: { type: "readOnly" },
      },
    };
  });
  const agent = Object.assign(new FakeCodex(), {
    providerInstanceId: "codex:fixture",
    history,
  });
  agent.identity.cwd = cwd;
  let active: Fixture | undefined;
  const close = async () => {
    if (!active) return;
    active.socket.close();
    await active.stopRunner();
    assert(!existsSync(active.instanceDir));
    active = undefined;
  };
  t.after(async () => {
    await close();
    rmSync(root, { recursive: true, force: true });
  });
  const launch = async () => {
    await close();
    active = await startFixture(
      root,
      cwd,
      "dev-matrix-" + randomUUID(),
      undefined,
      undefined,
      agent,
    );
    const f = active;
    return {
      socket: f.socket,
      send: async (command: CoraxCommand) => {
        const result: unknown = await sendCommand(f, randomUUID(), command);
        assert(isCoraxCommandResultEnvelope(result));
        return result;
      },
    };
  };
  return {
    file,
    cwd,
    agent,
    launch,
    close,
    calls,
    setFault: (v: Fault) => {
      fault = v;
    },
  };
}

export async function seed(h: ReturnType<typeof harness>) {
  const { socket, send } = await h.launch();
  const { sessionId, threadId } = await send({ type: "session.create" });
  assert(sessionId && threadId);
  const { turnId } = await send({
    type: "turn.send",
    sessionId,
    text: "prior public",
    messageId: "first",
  });
  assert(turnId);
  const requested = waitForMessage(
    socket,
    (m) => (m.event as CoraxEvent)?.type === "approval.requested",
  );
  h.agent.emitServerRequest({
    id: 17,
    method: "item/fileChange/requestApproval",
    params: {
      threadId,
      turnId,
      itemId: "old-file",
      startedAtMs: Date.now(),
      grantRoot: null,
    },
  });
  const { approvalId } = ((await requested).event as CoraxEvent).payload;
  assert(typeof approvalId === "string");
  const reply = {
    type: "approval.respond",
    sessionId,
    approvalId,
    decision: "decline",
  } as const;
  assert((await send(reply)).ok);
  h.agent.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  const replay = { type: "session.replay", sessionId, lastSeq: 0 } as const;
  const { events, replayComplete } = await send(replay);
  assert(events && replayComplete);
  assert.equal(events.at(-1)?.type, "turn.completed");
  assert.equal(events.filter((e) => e.type === "approval.resolved").length, 1);
  await h.close();
  return { sessionId, threadId, events, reply, replay };
}

export function database(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return {
      bindings: db
        .prepare(
          "SELECT generation,native_id,state,persistence FROM agent_binding ORDER BY generation",
        )
        .all()
        .map((row) => ({ ...row })),
      approvals: db
        .prepare("SELECT * FROM approval ORDER BY approval_id")
        .all(),
      groups: db.prepare("SELECT COUNT(*) AS n FROM conversation").get()?.n,
    };
  } finally {
    db.close();
  }
}
