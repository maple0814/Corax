import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import {
  CodexAppServer,
  type CodexRequestMethod,
} from "../../src/codex/app-server.js";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
import {
  sendCommand,
  startPortFixture,
  waitForMessage,
  type Fixture,
} from "./runner-server.js";

export const local = { historySource: "corax" } as const;

// A fresh app-server per launch; only the disposable project and its SQLite history survive.
export function localWire(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-local-wire-")));
  let active: Fixture<CodexAppServer> | undefined;
  let launches = 0;
  async function stop() {
    if (!active) return;
    active.socket.close();
    await active.stopRunner();
    assert(!active.codex.isRunning);
    active = undefined;
  }
  t.after(async () => {
    await stop();
    rmSync(root, { recursive: true, force: true });
  });
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  copyFileSync(
    new URL("./codex-stdio.mjs", import.meta.url),
    join(workspace, "app-server"),
  );
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
  return async (mode: string) => {
    await stop();
    let domain = "codex:" + "a".repeat(32);
    class TestAdapter extends CodexAppServer {
      protected override resolveDomain() {
        return domain;
      }
      override async startThread(
        cwd: string,
        temporary?: boolean,
        threadSource?: "user",
      ) {
        const reply = await super.startThread(cwd, temporary, threadSource);
        if (mode === "lost_reply") throw new Error("lost_carrier_reply");
        return reply;
      }
    }
    const codex = new TestAdapter({
      cwd: workspace,
      executable: process.execPath,
      nativeHistory: true,
      env: { PATH: process.env.PATH, CORAX_APP_SERVER_TEST_MODE: mode },
    });
    const calls: string[] = [];
    codex.on("requestMethod", ({ method }: CodexRequestMethod) => {
      calls.push(method);
      if (method === "thread/start" && mode === "domain_change")
        domain = "codex:" + "b".repeat(32);
      if (["thread/list", "thread/read", "thread/resume"].includes(method))
        throw new Error("native_history_forbidden");
    });
    let store!: SqliteStore;
    const f = await startPortFixture(
      root,
      workspace,
      `dev-local-wire-${++launches}`,
      codex,
      (db) => {
        store = db;
      },
    );
    active = f;
    const events: CoraxEvent[] = [];
    f.socket.on("message", (data) => {
      const { event } = JSON.parse(data.toString());
      if (isCoraxEvent(event)) events.push(event);
    });
    const wait = async (type: CoraxEvent["type"]) => {
      const received = () => events.some((e) => e.type === type);
      if (!received()) await waitForMessage(f.socket, received);
      return events.find((e) => e.type === type)!;
    };
    return {
      f,
      store,
      events,
      wait,
      requests: () => calls.filter((m) => /^(thread|turn)\//.test(m)),
    };
  };
}

export async function createLocal({ f }: { f: Fixture<CodexAppServer> }) {
  const { sessionId, threadId } = await sendCommand(f, "create", {
    type: "session.create",
    ...local,
  });
  assert(sessionId && threadId);
  const send = {
    type: "turn.send",
    ...local,
    sessionId,
    messageId: "original",
    text: "Keep the first instruction",
  } as const;
  return { sessionId, threadId, send };
}
