import { referencePrompt } from "../../src/context/turn-input.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import {
  isCoraxCommandResultEnvelope,
  type CoraxCommand,
} from "@corax/protocol";
import { NativeHistory } from "../../src/codex/native-history.js";
import { workspaceDatabasePath } from "../../src/persistence/sqlite-store.js";
import {
  FakeCodex,
  sendCommand,
  startFixture,
  type Fixture,
} from "./runner-server.js";

// Two synthetic native records in one provider domain. The deliberately mixed
// thread/list response exercises the real local scope decoder, not a mock filter.
function project(root: string, name: string) {
  const cwd = join(root, name, "same-project");
  mkdirSync(cwd, { recursive: true });
  return {
    cwd,
    marker: randomUUID(),
    id: randomUUID(),
    source: "appServer",
    ephemeral: false,
    status: { type: "idle" },
    updatedAt: 1,
    turns: [] as { id: string; status: string; items: unknown[] }[],
  };
}
type Project = ReturnType<typeof project>;
class LocalAgent extends FakeCodex {
  carrier: string;
  readonly providerInstanceId = "codex:fixture";
  readonly calls: string[] = [];
  readonly prompts: string[] = [];
  readonly history: NativeHistory;
  constructor(
    readonly own: Project,
    readonly other: Project,
    readonly source: "native" | "corax",
  ) {
    super();
    this.carrier = own.id;
    this.identity.cwd = own.cwd;
    this.history = new NativeHistory(own.cwd, async (method, params) => {
      this.calls.push(method);
      assert.equal(source, "native", "local_history_rpc");
      if (method === "thread/list")
        return {
          id: 1,
          result: {
            data: (params.includedThreadIds ? [own] : [own, other]).map(
              (p) => ({ ...p, preview: p.marker }),
            ),
            nextCursor: null,
          },
        };
      assert.equal(params.threadId, own.id);
      if (method === "thread/read") return { id: 2, result: { thread: own } };
      assert.equal(method, "thread/resume");
      assert.equal(params.cwd, own.cwd);
      assert.equal(params.sandbox, "read-only");
      assert.equal(params.approvalPolicy, "on-request");
      return {
        id: 3,
        result: {
          thread: own,
          cwd: own.cwd,
          approvalPolicy: "on-request",
          sandbox: { type: "readOnly" },
        },
      };
    });
  }
  override async startThread(
    cwd?: string,
    temporary?: boolean,
    threadSource?: "user",
  ) {
    this.threadStarts++;
    if (this.source === "corax") {
      assert.equal(cwd, this.own.cwd);
      assert.equal(temporary, false);
      assert.equal(threadSource, "user");
      this.carrier = randomUUID();
    }
    return { id: this.carrier, raw: {} };
  }
  override async startTurn(...args: Parameters<FakeCodex["startTurn"]>) {
    const [threadId, request] = args;
    const text = referencePrompt(request ?? "", args[4] ?? {});
    assert.equal(threadId, this.carrier);
    assert(!text?.includes(this.other.marker));
    if (this.source === "native" && this.own.turns.length)
      assert(!text?.includes(this.own.marker));
    this.prompts.push(text ?? "");
    this.turnStarts++;
    this.calls.push("turn/start");
    return { id: randomUUID(), raw: {} };
  }
  finish(turnId: string, status = "completed") {
    if (this.source === "native")
      this.own.turns.push({ id: turnId, status, items: [] });
    this.emitNotification("turn/completed", {
      threadId: this.carrier,
      turn: { id: turnId, status },
    });
  }
}
async function request(f: Fixture, command: CoraxCommand) {
  const response: unknown = await sendCommand(f, randomUUID(), command);
  assert(isCoraxCommandResultEnvelope(response));
  return response;
}
function localCommand(cmd: CoraxCommand): CoraxCommand {
  switch (cmd.type) {
    case "turn.send":
      return {
        ...cmd,
        historySource: "corax",
        messageId: cmd.messageId ?? randomUUID(),
      };
    case "session.create":
    case "session.open":
    case "session.replay":
    case "agent.handoff":
      return { ...cmd, historySource: "corax" };
    default:
      return cmd;
  }
}
export function sameNameProjects(
  t: TestContext,
  source: "native" | "corax" = "native",
) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-projects-")));
  const a = project(root, "a"),
    b = project(root, "b");
  const db = (p: Project) => workspaceDatabasePath(root, p.cwd);
  assert.notEqual(db(a), db(b));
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
  const launch = async (
    p: Project,
    other: Project,
    providers?: Parameters<typeof startFixture>[4],
    configureStore?: Parameters<typeof startFixture>[3],
  ) => {
    await close();
    const agent = new LocalAgent(p, other, source);
    const f = await startFixture(
      root,
      p.cwd,
      "dev-switch-" + randomUUID(),
      configureStore,
      providers,
      agent,
    );
    active = f;
    return {
      agent,
      socket: f.socket,
      stopRunner: f.stopRunner,
      send: (cmd: CoraxCommand) =>
        request(f, source === "corax" ? localCommand(cmd) : cmd),
    };
  };
  return { a, b, launch };
}
