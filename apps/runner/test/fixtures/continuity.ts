import { projectionFor } from "../../src/server/runner-history.js";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteStore } from "../../src/persistence/sqlite-store.js";
import { SessionService } from "../../src/server/session-service.js";
import { FakeCodex } from "./runner-server.js";
import {
  referencePrompt,
  type ContextReferences,
} from "../../src/context/turn-input.js";
import {
  NativeFailure,
  type NativePort,
} from "../../src/codex/native-history.js";
import type {
  CoraxCommand,
  CoraxCommandResult,
  ModelSelection,
} from "@corax/protocol";

class Agent extends FakeCodex {
  providerInstanceId = "codex:test";
  resumes: unknown[] = [];
  refused = false;
  prompts: string[] = [];
  images?: string[];
  steerMain?: import("../../src/codex/app-server.js").CodexAppServerPort["steerMain"];
  history: NativePort = {
    list: async () => ({
      items: [{ nativeId: "external", title: "project", updatedAt: 1 }],
      truncated: false,
    }),
    read: async (_id, after) => ({
      head: "external-turn",
      messages: after ? [] : [{ role: "user", text: "external question" }],
      truncated: false,
    }),
    resume: async (id, head) => {
      this.resumes.push([id, head]);
      if (this.refused) throw new NativeFailure("native_busy");
    },
  };
  override async startTurn(
    threadId: string,
    text: string,
    selection?: ModelSelection,
    mode?: "plan",
    references?: ContextReferences,
    _permission?: import("@corax/protocol").TurnPermission,
    images?: string[],
  ) {
    this.images = images;
    this.prompts.push(referencePrompt(text, references ?? {}));
    return super.startTurn(threadId, text, selection, mode, references);
  }
}
export function setup(
  createProviders?: (
    path: string,
  ) => import("../../src/providers/service.js").Providers,
) {
  const workspace = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-continuity-")),
  );
  const path = join(workspace, "history.sqlite");
  const agent = new Agent();
  const runners = new Set<() => void>();
  function launch(
    assets?: import("../../src/server/runner-assets.js").RunnerAssetRegistry,
  ) {
    const store = new SqliteStore(path);
    store.recoverInterrupted();
    const server = new SessionService(
      agent,
      workspace,
      (type, session, payload, ids) => {
        const event = {
          version: 1,
          seq: store.latestSequence() + 1,
          eventId: randomUUID(),
          sessionId: session.id,
          threadId: session.threadId,
          turnId: ids?.turnId,
          itemId: ids?.itemId,
          occurredAt: new Date().toISOString(),
          type,
          payload,
        } as const;
        return store.appendEvent(event, {
          ...projectionFor(event),

          initialImport: ids?.initialImport,
          importDigest: ids?.importDigest,
          publicReceipt: ids?.publicReceipt,
          resume: ids?.resume,
        });
      },
      () => "ready",
      store,
      createProviders?.(path),
      undefined,
      undefined,
      assets,
    );
    function close() {
      if (!runners.delete(close)) return;
      try {
        server.dispose();
      } finally {
        store.close();
      }
    }
    runners.add(close);
    const send = (c: CoraxCommand) =>
      server.execute(c) as Promise<CoraxCommandResult>;
    const finish = (threadId: string, id: string, status = "completed") =>
      server.handleNotification({
        method: "turn/completed",
        params: { threadId, turn: { id, status } },
      });
    return {
      store,
      send,
      stopTools: () => server.stopTools(),
      finish,
      request: server.handleServerRequest.bind(server),
      notify: (method: string, params: Record<string, unknown>) =>
        server.handleNotification({ method, params }),
      started: (threadId: string, turnId: string) =>
        server.handleNotification({
          method: "turn/started",
          params: { threadId, turnId },
        }),
      close,
    };
  }
  return {
    workspace,
    launch,
    agent,
    cleanup() {
      for (const close of runners) close();
      rmSync(workspace, { recursive: true, force: true });
    },
  };
}
