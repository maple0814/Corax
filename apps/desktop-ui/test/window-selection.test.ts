import assert from "node:assert/strict";
import test from "node:test";
import { CORAX_VERSION, type SessionSummary } from "@corax/protocol";
import { WindowSelection, textOwner } from "../src/app/window-selection.js";
import { editDraft } from "../src/app/use-window-drafts.js";
import { CoraxRunnerClient } from "../src/runner/client.js";
import { sameProject, selectedWorkspace } from "../src/runner/workspace.js";

const a = "/a/callback";
const b = "/b/callback";
const group = { sessionId: "original", threadId: "thread" };
const list = (workspace: string): SessionSummary[] =>
  ["latest", "original"].map((id) => ({
    id,
    workspace,
    threadId: "thread",
    status: "idle",
    createdAt: "2026-12-24T00:00:00Z",
    updatedAt: "2026-12-24T00:00:00Z",
  }));

test("a project returns to its verified group, never the same title, another root or a changed thread", () => {
  const choices = new WindowSelection();
  choices.remember(a, group);
  assert.equal(choices.cold(b, list(b))?.id, "latest");
  assert.equal(choices.cold(a, list(a))?.id, "original");
  assert.throws(() => choices.cold(a, list(b)), /history_unavailable/);
  assert.throws(
    () => choices.cold(a, [...list(a), ...list(a)]),
    /history_unavailable/,
  );
  assert.throws(
    () => choices.cold(a, [{ ...list(a)[1], threadId: "replaced" }]),
    /history_unavailable/,
  );
  assert.equal(choices.cold(a, []), undefined);
  for (let i = 0; i < 16; i++) choices.remember(`/other/${i}`, group);
  assert.equal(choices.cold(a, list(a))?.id, "latest");
  assert.equal(choices.cold("/other/0", list("/other/0"))?.id, "original");
});

test("window text follows the logical group but a scratch draft belongs to one Runner only", () => {
  const owner = textOwner(a, "generation-1", group)!;
  let drafts = editDraft(new Map(), owner, "unsent");
  assert.equal(drafts.get(textOwner(a, "generation-2", group)!), "unsent");
  for (const other of [
    textOwner(b, "generation-1", group),
    textOwner(a, "generation-1", {}),
    textOwner(a, "generation-1", { ...group, threadId: "changed" }),
    textOwner(a, "generation-1", { ...group, sessionId: "other" }),
  ])
    assert(!drafts.has(other!));
  assert.notEqual(textOwner(a, "one", {}), textOwner(a, "two", {}));
  assert.equal(textOwner(a, "one", { sessionId: "partial" }), undefined);
  for (let i = 0; i < 31; i++) drafts = editDraft(drafts, `other-${i}`, "note");
  drafts = editDraft(drafts, owner, (v) => v + " edited");
  drafts = editDraft(drafts, "last", "fresh");
  assert.equal(drafts.size, 32);
  assert(!drafts.has("other-0"));
  assert.equal(drafts.get(owner), "unsent edited");
  assert(!editDraft(drafts, owner, "").has(owner));
});

test("the selected workspace is checked before WebSocket creation and remains pinned on reconnect", async (t) => {
  for (const value of [null, 42, " ", "invalid\0root", "x".repeat(4097)])
    assert.throws(() => selectedWorkspace(value), /workspace_selection_failed/);
  assert(!sameProject(a, a.toUpperCase()));
  assert(sameProject(String.raw`\\?\C:\Git\A`, String.raw`c:\git\a`));
  assert(
    sameProject(
      String.raw`\\?\UNC\Server\Projects\A`,
      String.raw`\\server\projects\a`,
    ),
  );
  assert(!sameProject(String.raw`C:\Git\A`, String.raw`D:\Git\A`));
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      version: CORAX_VERSION,
      protocolVersion: 1,
      secretBearing: true,
      port: 4310,
      instanceId: "other",
      workspace: b,
      token: "0".repeat(48),
      codexVersion: "unknown",
    }),
  );
  const socket = t.mock.method(globalThis, "WebSocket", () => {
    throw new Error("unexpected_socket");
  });
  const client = new CoraxRunnerClient();
  await assert.rejects(client.connect(a), /workspace_selection_failed/);
  client.disconnect();
  await assert.rejects(client.connect(), /workspace_selection_failed/);
  assert.equal(socket.mock.callCount(), 0);
  assert.equal(client.workspace, undefined);
});

test("same-window replacement never falls back to the latest group or an old selection", () => {
  const choices = new WindowSelection();
  const head = list(a).slice(0, 1);
  choices.remember(a, group);
  assert.equal(choices.cold(a, head)?.id, "latest");
  for (const rows of [head, [], [{ ...list(a)[1], threadId: "other" }]])
    assert.throws(
      () => choices.replacement(a, rows, false),
      /history_unavailable/,
    );
  assert.throws(
    () => choices.replacement(b, list(b), true),
    /history_unavailable/,
  );
  assert.deepEqual(choices.replacement(a, head, true), {
    id: "original",
    threadId: "thread",
  });
  assert.equal(choices.replacement(a, list(a), false)?.id, "original");
  choices.remember(a, {});
  assert.equal(choices.replacement(a, list(a), false), undefined);
});
