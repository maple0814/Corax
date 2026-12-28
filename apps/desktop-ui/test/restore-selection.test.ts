import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxCommandResultEnvelope } from "@corax/protocol";
import { restoreSelection } from "../src/app/restore-selection.js";
import {
  reloadTarget,
  type ImportSelection,
} from "../src/app/import-selection.js";
import { textOwner } from "../src/app/window-selection.js";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";

const response = { version: 1, kind: "result", requestId: "open" } as const;
const refused = (code: string): CoraxCommandResultEnvelope => ({
  ...response,
  ok: false,
  error: { code, message: "refused" },
});
const opened = {
  ...response,
  ok: true,
  sessionId: "A",
  threadId: "thread-a",
  readOnly: false,
} as const;
function fixture(supportTitles = true) {
  let state = initialConversationState;
  const owner = () => textOwner("/fixture", "runner", state)!;
  const drafts = new Map([[owner(), "unsent"]]);
  const replay: unknown[] = [];
  const commands: unknown[] = [];
  const open = (
    sessionId: string,
    result: CoraxCommandResultEnvelope,
    reconnect?: ConversationUiState | "replacement",
    current = true,
    expectedThread?: string,
    imported?: ImportSelection,
  ) =>
    restoreSelection(
      {
        workspace: "/fixture",
        async command(cmd) {
          commands.push(cmd);
          if (!supportTitles && cmd.type === "session.open" && cmd.includeTitle)
            return refused("invalid_command_envelope");
          if (cmd.type === "session.transcript")
            return {
              ...response,
              ok: true,
              sessionId: cmd.sessionId,
              threadId: cmd.threadId,
              transcript: {
                messages: [],
                throughSeq: 0,
                complete: true,
              },
            } as CoraxCommandResultEnvelope;
          return result;
        },
        async restoreSession(...args) {
          replay.push(args);
        },
      },
      sessionId,
      reconnect,
      () => current,
      (action) => {
        state = conversationReducer(state, action);
      },
      expectedThread,
      imported,
    );
  return {
    open,
    replay,
    commands,
    state: () => state,
    draft: () => drafts.get(owner()) ?? "",
    setDraft: (value: string) => {
      drafts.set(owner(), value);
    },
  };
}
test("session open requests a title and retries the legacy shape on old Runners", async () => {
  const f = fixture(false);
  await f.open("A", opened);
  assert.deepEqual(f.commands, [
    {
      type: "session.open",
      sessionId: "A",
      historySource: "corax",
      includeTitle: true,
    },
    { type: "session.open", sessionId: "A", historySource: "corax" },
    { type: "session.transcript", sessionId: "A", threadId: "thread-a" },
  ]);
  assert.deepEqual(f.replay, [["A", "thread-a"]]);
});
test("a stale title capability refusal does not issue a legacy open after scope changes", async () => {
  const f = fixture(false);
  await f.open("A", refused("invalid_command_envelope"), undefined, false);
  assert.equal(f.commands.length, 1);
  assert.deepEqual(f.replay, []);
});
test("replacement replays the exact group from zero and refuses a missing off-page group", async () => {
  const f = fixture();
  for (const result of [
    refused("session_not_found"),
    { ...opened, threadId: "changed" },
  ])
    await assert.rejects(
      f.open("A", result, "replacement", true, "thread-a"),
      /history_unavailable/,
    );
  assert.equal(f.state(), initialConversationState);
  assert.deepEqual(f.replay, []);
  await f.open("A", opened, "replacement", true, "thread-a");
  assert.deepEqual(f.replay, [["A", "thread-a"]]);
});

for (const code of [
  "session_scope_mismatch",
  "session_scope_unverified",
  "session_not_found",
]) {
  test(`one refused history cannot force a new session or replace the selected stream: ${code}`, async () => {
    const f = fixture();
    await f.open("B", refused(code));
    assert.equal(f.state().sessionId, undefined);
    assert(f.state().historyReadOnly && f.state().selectionBlocked);
    assert.equal(f.draft(), "unsent");
    assert.deepEqual(f.replay, []);
    assert(!conversationReducer(f.state(), { type: "reset" }).historyReadOnly);
    await f.open("A", opened);
    assert.equal(f.draft(), "");
    assert(!f.state().historyReadOnly && !f.state().error);
    f.setDraft("continue A");
    await f.open("B", refused(code));
    assert.equal(f.state().sessionId, "A");
    assert.equal(f.state().threadId, "thread-a");
    assert.equal(f.draft(), "continue A");
    assert(!f.state().historyReadOnly);
    assert.equal(f.state().error, "historyOpenRefused");
    assert.deepEqual(f.replay, [["A", "thread-a"]]);
    await assert.rejects(
      f.open("A", refused(code), f.state()),
      /history_unavailable/,
    );
  });
}
test("an unchanged import outside the first five needs its exact local identity before replay", async () => {
  const f = fixture();
  const summary = {
    id: "A",
    threadId: "thread-a",
    workspace: "/fixture",
    status: "idle",
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
  } as const;
  const local = {
    ...opened,
    continuation: "local",
    status: summary.status,
    openedSession: summary,
  } as const;
  const target = reloadTarget("A", "Title", [], [summary], {});
  for (const response of [
    opened,
    { ...local, readOnly: true },
    { ...local, continuation: "resume" as const },
    { ...local, openedSession: { ...summary, workspace: "/other" } },
    { ...local, openedSession: { ...summary, id: "B" } },
    {
      ...local,
      openedSession: { ...summary, createdAt: "2026-12-26T00:00:00.000Z" },
    },
    {
      ...local,
      threadId: "other",
      openedSession: { ...summary, threadId: "other" },
    },
  ])
    await assert.rejects(
      f.open("A", response, undefined, true, target.threadId, target.imported),
      /history_unavailable/,
    );
  assert.equal(f.state(), initialConversationState);
  assert.deepEqual(f.replay, []);
  assert.equal(
    await f.open("A", local, undefined, true, target.threadId, target.imported),
    summary,
  );
  assert.deepEqual(f.replay, [["A", "thread-a"]]);
});

test("only an explicit import can open outside the refreshed head; listed legacy replies retain their title identity", async () => {
  const f = fixture();
  const summary = {
    id: "A",
    threadId: "thread-a",
    workspace: "/fixture",
    status: "idle",
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
  } as const;
  assert.throws(
    () => reloadTarget("A", undefined, [], [summary], opened),
    /history_unavailable/,
  );
  assert.throws(
    () =>
      reloadTarget("A", "Title", [], [summary], {
        ...opened,
        threadId: "other",
      }),
    /history_unavailable/,
  );
  const target = reloadTarget("A", "Title", [summary], [], {});
  assert.equal(
    await f.open(
      "A",
      opened,
      undefined,
      true,
      target.threadId,
      target.imported,
    ),
    summary,
  );
  assert.deepEqual(f.replay, [["A", "thread-a"]]);
});

test("off-page selection checks the workspace before dispatch and replay", async () => {
  const f = fixture();
  const summary = {
    id: opened.sessionId,
    threadId: opened.threadId,
    workspace: "/fixture",
    status: "idle",
    updatedAt: "2026-12-25T00:00:00.000Z",
    createdAt: "2026-12-25T00:00:00.000Z",
  } as const;
  const response = {
    ...opened,
    continuation: "local",
    status: summary.status,
    openedSession: summary,
  } as const;
  await assert.rejects(
    f.open("A", {
      ...response,
      openedSession: { ...summary, workspace: "/other" },
    }),
    /history_unavailable/,
  );
  assert.equal(f.state(), initialConversationState);
  assert.deepEqual(f.replay, []);
  assert.equal(await f.open("A", response), summary);
  assert.deepEqual(f.replay, [["A", "thread-a"]]);
});

test("wrong identity, missing flags and unexpected errors cannot be treated as an isolated refusal", async () => {
  const f = fixture();
  for (const result of [
    { ...opened, sessionId: "B" },
    { ...opened, readOnly: undefined },
    { ...refused("session_not_found"), sessionId: "B" },
    refused("command_failed"),
  ])
    await assert.rejects(f.open("A", result), /history_unavailable/);
  await f.open("B", refused("session_not_found"), undefined, false);
  await f.open("A", opened, undefined, false);
  assert.equal(f.state(), initialConversationState);
  assert.equal(f.draft(), "unsent");
  const connected = {
    ...f.state(),
    sessionId: "A",
    threadId: "thread-a",
    lastSequence: 84,
  };
  await assert.rejects(
    f.open("A", { ...opened, threadId: "wrong" }, connected),
    /history_unavailable/,
  );
  await f.open("A", opened, connected);
  assert.deepEqual(f.replay, [["A", "thread-a", 84]]);
});
test("a listed thread cannot be replaced by a different thread on either a success or a refusal", async () => {
  const f = fixture();
  for (const result of [
    opened,
    { ...refused("session_not_found"), threadId: "thread-a" },
  ])
    await assert.rejects(
      f.open("A", result, undefined, true, "other-thread"),
      /history_unavailable/,
    );
  assert.equal(f.state(), initialConversationState);
  assert.equal(f.draft(), "unsent");
  assert.deepEqual(f.replay, []);
  await f.open("A", opened, undefined, true, "thread-a");
  assert.deepEqual(f.replay, [["A", "thread-a"]]);
});
test("a missing send target keeps its group and blocks implicit creation until explicitly reopened", async () => {
  const f = fixture();
  await f.open("A", opened);
  const pending = conversationReducer(f.state(), {
    type: "send_requested",
    message: { role: "user", id: "m", text: "continue" },
  });
  for (const sessionId of ["A", undefined, "B"]) {
    const state = conversationReducer(pending, {
      type: "command_result",
      commandType: "turn.send",
      result: { ...refused("session_not_found"), sessionId },
    });
    assert.equal(state.sessionId, "A");
    assert.equal(state.threadId, "thread-a");
    assert.equal(state.messages.at(-1)?.delivery, "failed");
    assert.equal(state.historyReadOnly, sessionId !== "B");
    if (sessionId === "B") continue;
    assert(state.selectionBlocked);
    assert(conversationReducer(state, { type: "clear_error" }).historyReadOnly);
    const restored = conversationReducer(state, {
      type: "command_result",
      commandType: "session.open",
      result: opened,
    });
    assert(!restored.historyReadOnly && !restored.selectionBlocked);
    assert.equal(restored.sessionId, "A");
  }
});

test("read-only reconnect refreshes rebuild access without losing the cursor, draft or group", async () => {
  const f = fixture();
  const ready = { ...opened, readOnly: true, continuation: "rebuild" } as const;
  const paused = {
    ...ready,
    continuation: "replay",
    rebuildPending: true,
  } as const;
  await f.open("A", ready);
  f.setDraft("continue A");
  for (const result of [
    paused,
    { ...ready, continuation: "replay" } as const,
    paused,
    ready,
  ]) {
    const previous = f.state();
    await f.open("A", result, { ...previous, lastSequence: 84 });
    assert.equal(f.state().continuation, result.continuation);
    assert.equal(
      f.state().rebuildPending,
      result === paused ? true : undefined,
    );
    assert.equal(f.state().messages, previous.messages);
    assert.equal(f.state().historyReadOnly, true);
    assert.equal(f.draft(), "continue A");
    assert.deepEqual(f.replay.at(-1), ["A", "thread-a", 84]);
  }
  await f.open("A", paused);
  assert.equal(f.state().rebuildPending, true);
  await f.open("B", { ...opened, sessionId: "B", threadId: "thread-b" });
  assert.equal(f.state().rebuildPending, undefined);
  assert.equal(f.state().historyReadOnly, false);
  assert.equal(f.draft(), "");
});

test("storage on create, switch and reconnect follows the selected receipt without changing send access", async () => {
  const created = conversationReducer(initialConversationState, {
    type: "command_result",
    commandType: "session.create",
    result: {
      ...response,
      ok: true,
      sessionId: "A",
      threadId: "thread-a",
      nativePersistence: "temporary",
    },
  });
  assert.equal(created.nativePersistence, "temporary");
  assert.equal(
    conversationReducer(created, { type: "reset" }).nativePersistence,
    undefined,
  );
  const f = fixture();
  const live = {
    ...opened,
    continuation: "live",
    nativePersistence: "temporary",
  } as const;
  await f.open("A", live);
  f.setDraft("working");
  const messages = f.state().messages;
  for (const nativePersistence of [undefined, "temporary"] as const) {
    await f.open(
      "A",
      { ...live, nativePersistence },
      { ...f.state(), lastSequence: 11 },
    );
    assert.equal(f.state().nativePersistence, nativePersistence);
    assert.equal(f.state().messages, messages);
    assert.equal(f.draft(), "working");
    assert.deepEqual(f.replay.at(-1), ["A", "thread-a", 11]);
  }
  await f.open("B", {
    ...opened,
    sessionId: "B",
    threadId: "thread-b",
    continuation: "resume",
    nativePersistence: "persistent",
  });
  assert.equal(f.state().nativePersistence, "persistent");
  for (const [sessionId, threadId] of [
    ["A", "thread-b"],
    ["B", "thread-a"],
  ])
    assert.equal(
      conversationReducer(f.state(), {
        type: "binding_notice",
        sessionId,
        threadId,
        nativePersistence: "temporary",
      }),
      f.state(),
    );
  const legacy = {
    ...opened,
    readOnly: true,
    continuation: "rebuild",
    nativePersistence: "legacy",
  } as const;
  await f.open("A", legacy);
  assert.equal(f.state().nativePersistence, "legacy");
  await f.open(
    "A",
    { ...opened, readOnly: true, continuation: "replay", rebuildPending: true },
    f.state(),
  );
  assert.equal(f.state().nativePersistence, undefined);
  assert(f.state().historyReadOnly && f.state().rebuildPending);
});

test("reconnect changes between live and resume without replacing the transcript or draft", async () => {
  const f = fixture();
  const saved = {
    ...opened,
    nativePersistence: "persistent",
    continuation: "resume",
  } as const;
  await f.open("A", saved);
  f.setDraft("keep this draft");
  const messages = f.state().messages;
  for (const continuation of ["live", "resume"] as const) {
    await f.open(
      "A",
      { ...saved, continuation },
      { ...f.state(), lastSequence: 47 },
    );
    assert.equal(f.state().continuation, continuation);
    assert.equal(f.state().messages, messages);
    assert.equal(f.draft(), "keep this draft");
    assert.deepEqual(f.replay.at(-1), ["A", "thread-a", 47]);
  }
});
