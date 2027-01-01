import { referencePrompt } from "../src/context/turn-input.js";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { isHandoff, isProviderSettings, remoteRef } from "@corax/protocol";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
async function switchedToText(t: TestContext) {
  const prompts: string[] = [];
  let entry: string | undefined;
  let store!: SqliteStore;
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
          prompts.push(JSON.parse(String(init?.body)).messages[0].content);
          return Response.json({
            choices: [
              { finish_reason: "stop", message: { content: "answer from B" } },
            ],
          });
        },
      ),
  );
  t.after(f.close);
  writeFileSync(join(f.workspace, "AGENTS.md"), "PROJECT_PRIVATE");
  const settings = await sendCommand(f, "save", {
    type: "provider.manage",
    action: "save",
    baseUrl: "https://example.invalid/v1",
    name: "helper",
    key: randomUUID(),
  });
  assert("providers" in settings && isProviderSettings(settings.providers));
  const target = remoteRef(settings.providers.providers[0]!.id, "helper");
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "first", {
    type: "turn.send",
    sessionId,
    text: "public constraint",
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  const preview = await sendCommand(f, "preview", {
    type: "agent.handoff",
    sessionId,
    target,
  });
  assert("handoff" in preview && isHandoff(preview.handoff));
  assert.match(preview.handoff.summary, /public constraint/);
  assert.equal(prompts.length, 0);
  const command = {
    type: "turn.send",
    sessionId,
    main: target,
    text: "help",
  } as const;
  assert.equal(
    (await sendCommand(f, "deny", command)).error?.code,
    "handoff_required",
  );
  assert.equal(
    (await sendCommand(f, "stale", { ...command, handoff: "0".repeat(64) }))
      .error?.code,
    "binding_changed",
  );
  assert.equal(prompts.length, 0);
  for (const [issue, extra, expected] of [
    ["conflict", { selection: { id: "native-only" } }, "model_not_available"],
    ["skill-to-api", { text: "/skill review private" }, "skill_unavailable"],
  ] as const) {
    const blocked = await sendCommand(f, issue, {
      ...command,
      ...extra,
      handoff: preview.handoff.digest,
    });
    assert.equal(blocked.error?.code, expected);
    assert.equal(prompts.length, 0);
  }
  const done = waitForMessage(
    f.socket,
    (m) => (m.event as { type?: string })?.type === "turn.completed",
  );
  assert.ok(
    (
      await sendCommand(f, "accepted", {
        ...command,
        handoff: preview.handoff.digest,
      })
    ).ok,
  );
  await done;
  assert.equal(prompts.length, 1);
  assert.doesNotMatch(prompts[0]!, /PROJECT_PRIVATE/);
  assert.match(prompts[0]!, /public constraint/);
  assert.equal(
    (
      await sendCommand(f, "skip-back", {
        type: "turn.send",
        sessionId,
        main: "codex",
        text: "continue",
      })
    ).error?.code,
    "handoff_required",
  );
  assert.equal(f.codex.turnStarts, 1);
  const back = await sendCommand(f, "back", {
    type: "agent.handoff",
    sessionId,
    target: "codex",
  });
  assert("handoff" in back && isHandoff(back.handoff));
  assert.match(back.handoff.summary, /answer from B/);
  assert.doesNotMatch(back.handoff.summary, /public constraint/);
  const local: string[] = [];
  const threads: string[] = [];
  const start = f.codex.startTurn.bind(f.codex);
  f.codex.startTurn = async (id, text, selection, mode, references) => {
    threads.push(id);
    local.push(referencePrompt(text ?? "", references ?? {}));
    return start(id, text, selection, mode, references);
  };
  return {
    f,
    sessionId,
    threadId,
    store,
    target,
    back: back.handoff,
    local,
    threads,
    prompts,
  };
}

test("an unregistered remote runtime/model fails closed before creating a turn", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((sqlite) => {
    store = sqlite;
  });
  t.after(() => f.close());
  const created = await sendCommand(f, "create", { type: "session.create" });
  assert(created.sessionId);
  const startedThreads = f.codex.threadStarts;
  const startedTurns = f.codex.turnStarts;
  const claude = remoteRef("00000000-0000-4000-8000-000000000001", "claude");
  const handoff = await sendCommand(f, "claude-handoff", {
    type: "agent.handoff",
    sessionId: created.sessionId,
    target: claude,
  });
  assert.equal(handoff.error?.code, "model_not_available");
  const turn = await sendCommand(f, "claude-turn", {
    type: "turn.send",
    sessionId: created.sessionId,
    main: claude,
    text: "must not start",
  });
  assert.equal(turn.error?.code, "model_not_available");
  assert.equal(f.codex.threadStarts, startedThreads);
  assert.equal(f.codex.turnStarts, startedTurns);
  assert.equal(store.listEvents(created.sessionId, 0).events.length, 1);
});

test("Codex → text API → Codex uses consent-bound public history then only the missing delta", async (t) => {
  const { f, sessionId, threadId, back, local, prompts } =
    await switchedToText(t);
  const denied = await sendCommand(f, "disabled-skill", {
    type: "turn.send",
    sessionId,
    main: "codex",
    text: "/skill review continue",
    handoff: back.digest,
  });
  assert.equal(denied.error?.code, "skill_unavailable");
  assert.equal(local.length, 0);
  const enabled = await sendCommand(f, "enable", {
    type: "extension.manage",
    action: "enable",
  });
  assert(enabled.ok);
  const next = await sendCommand(f, "return", {
    type: "turn.send",
    sessionId,
    main: "codex",
    text: "/skill review continue",
    handoff: back.digest,
  });
  assert.ok(next.ok);
  assert.equal(local.length, 1);
  const reference = JSON.parse(local[0]!.split("\n")[1]!) as {
    history: string;
    skill: string;
  };
  assert.equal(reference.history, back.summary);
  assert.match(reference.skill, /corax:\/\/review\/checklist/);
  assert.doesNotMatch(local[0]!, /PROJECT_PRIVATE|public constraint/);
  assert.doesNotMatch(prompts[0]!, /checklist/);
  assert.equal(prompts.length, 1);
  assert.equal(f.codex.threadStarts, 1);
  assert.equal(f.codex.turnStarts, 2);
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: next.turnId, status: "completed" },
  });
});

for (const status of ["failed", "interrupted"] as const) {
  test(`return to Codex (${status}) keeps B's delta and requires fresh consent`, async (t) => {
    const {
      f,
      sessionId,
      threadId,
      store,
      target,
      back,
      local,
      threads,
      prompts,
    } = await switchedToText(t);
    assert.equal(back.truncated, false);
    const retry = {
      type: "turn.send",
      sessionId,
      main: "codex",
      text: "retry now",
    } as const;
    const first = await sendCommand(f, "switch-back", {
      ...retry,
      text: "unfinished question",
      handoff: back.digest,
    });
    assert(first.ok && first.turnId);
    f.codex.emitNotification("item/agentMessage/delta", {
      threadId,
      turnId: first.turnId,
      itemId: "reply",
      delta: "incomplete answer",
    });
    if (status === "interrupted") {
      assert(
        (await sendCommand(f, "stop", { type: "turn.interrupt", sessionId }))
          .ok,
      );
      assert.equal(f.codex.interruptCalls, 1);
    }
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: first.turnId, status },
    });
    const preview = async (id: string) => {
      const result = await sendCommand(f, id, {
        type: "agent.handoff",
        sessionId,
        target: "codex",
      });
      assert("handoff" in result && isHandoff(result.handoff));
      return result.handoff;
    };
    const current = await preview("after-failure");
    const history = store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.turnId === first.turnId);
    assert.equal(
      history
        .filter((e) => e.type === "message.delta" && e.itemId === "reply")
        .map((e) => e.payload.delta)
        .join(""),
      "incomplete answer",
    );
    assert.equal(history.at(-1)?.type, `turn.${status}`);
    assert.equal(store.bindings.lastMain(sessionId), target);
    assert.equal(current.throughSeq, back.throughSeq);
    assert.equal(current.summary, back.summary);
    assert.equal(current.truncated, true);
    assert.notEqual(current.digest, back.digest);
    assert.equal(
      (await sendCommand(f, "no-consent", retry)).error?.code,
      "handoff_required",
    );
    assert.equal(
      (await sendCommand(f, "old-consent", { ...retry, handoff: back.digest }))
        .error?.code,
      "binding_changed",
    );
    assert.deepEqual(threads, [threadId]);
    const next = await sendCommand(f, "fresh", {
      ...retry,
      handoff: current.digest,
    });
    assert(next.ok && next.turnId && next.turnId !== first.turnId);
    assert.deepEqual(threads, [threadId, threadId]);
    assert.match(local[1]!, /answer from B/);
    assert.doesNotMatch(
      local[1]!,
      /unfinished question|incomplete answer|public constraint|PROJECT_PRIVATE/,
    );
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: next.turnId, status: "completed" },
    });
    const after = await preview("after-success");
    assert.equal(after.summary, "");
    assert.equal(after.truncated, false);
    assert.equal(store.bindings.lastMain(sessionId), "codex");
    assert.equal(f.codex.threadStarts, 1);
    assert.equal(f.codex.turnStarts, 3);
    assert.equal(prompts.length, 1);
  });
}
