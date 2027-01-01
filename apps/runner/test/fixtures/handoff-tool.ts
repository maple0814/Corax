import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  digestText,
  handoffTool,
  isCoraxEvent,
  isHandoff,
  isProviderSettings,
  remoteRef,
} from "@corax/protocol";
import { LegacyApiProviders } from "./legacy-api.js";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
import { openFixture, sendCommand, waitForMessage } from "./runner-server.js";

export async function fixture(
  t: TestContext,
  respond: (index: number, signal: AbortSignal) => Response | Promise<Response>,
) {
  let store!: SqliteStore;
  let entry: string | undefined;
  const requests: string[] = [];
  const f = await openFixture(
    (sqlite) => {
      store = sqlite;
    },
    (path) =>
      new LegacyApiProviders(
        path,
        () => ({
          getPassword: () => entry ?? null,
          setPassword: (v: string) => {
            entry = v;
          },
          deletePassword: () => false,
        }),
        async (url, init) => {
          if (String(url).endsWith("/models"))
            return Response.json({ data: [{ id: "helper" }] });
          assert.equal(init?.redirect, "error");
          assert(init.signal);
          requests.push(String(init.body));
          return respond(requests.length, init.signal);
        },
      ),
  );
  t.after(f.close);
  writeFileSync(join(f.workspace, "AGENTS.md"), "PROJECT_PRIVATE");
  const settings = await sendCommand(f, "save", {
    type: "provider.manage",
    action: "save",
    name: "helper",
    baseUrl: "https://example.invalid/v1",
    key: randomUUID(),
  });
  assert("providers" in settings && isProviderSettings(settings.providers));
  const target = remoteRef(settings.providers.providers[0]!.id, "helper");
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const preview = async () => {
    const result = await sendCommand(f, randomUUID(), {
      type: "agent.handoff",
      sessionId,
      target,
    });
    assert("handoff" in result && isHandoff(result.handoff));
    return {
      transfer: result.handoff,
      digest:
        "handoffToolDigest" in result ? result.handoffToolDigest : undefined,
    };
  };
  assert.equal((await preview()).digest, undefined);
  const first = await sendCommand(f, "first", {
    type: "turn.send",
    sessionId,
    text: "public constraint A",
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: first.turnId, status: "completed" },
  });
  const { transfer, digest } = await preview();
  assert(digestText(digest));
  assert.notEqual(digest, transfer.digest);
  assert.match(transfer.summary, /public constraint A/);
  assert.equal(requests.length, 0);
  const command = {
    type: "turn.send",
    main: target,
    sessionId,
    text: "question B token=EXCLUDED",
    handoff: digest,
    handoffTool,
    messageId: randomUUID(),
  } as const;
  const terminal = () =>
    waitForMessage(
      f.socket,
      (m) =>
        isCoraxEvent(m.event) &&
        ["turn.failed", "turn.interrupted", "turn.completed"].includes(
          m.event.type,
        ),
    );
  return {
    f,
    store,
    threadId,
    sessionId,
    transfer,
    command,
    requests,
    preview,
    terminal,
    rotate: () => {
      entry = randomUUID();
    },
  };
}
