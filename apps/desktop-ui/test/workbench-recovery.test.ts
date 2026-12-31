import assert from "node:assert/strict";
import test from "node:test";
import type { DeskRequest, PendingInput, CoraxCommand } from "@corax/protocol";
import { QueueWriter } from "../src/features/composer/use-desk-history.js";
import type { CallDesk } from "../src/features/composer/desk-client.js";
import { ResumeWriter } from "../src/features/sessions/use-resume-state.js";
import type { CoraxRunnerClient } from "../src/runner/client.js";
import { packTransfer } from "../src/features/studio/transfer-budget.js";
import { locations } from "../src/features/studio/locations.js";

test("queue edits recover after rejection and lost acknowledgement without overwriting a competing revision", async () => {
  const a = { id: "a", target: "codex", text: "first", materials: [] };
  let revision = 0,
    items: PendingInput[] = [];
  const call = async (req: DeskRequest) => {
    if (req.kind === "load") return { kind: req.kind, revision, items };
    assert(req.kind === "save");
    assert.equal(req.revision, revision);
    if (req.items[0]?.text === "rejected") throw Error("desk_invalid");
    items = req.items;
    revision++;
    if (items[0]?.text === "unknown") throw Error("disconnected");
    return { kind: req.kind, revision };
  };
  const writer = new QueueWriter(call as CallDesk, "g", "thread", 0);
  await writer.persist([a]);
  await assert.rejects(writer.persist([{ ...a, text: "rejected" }]));
  await writer.persist([]);
  assert.equal(items.length, 0);
  await assert.rejects(writer.persist([{ ...a, text: "unknown" }]));
  await writer.persist([a]);
  assert.equal(revision, 4);
  await assert.rejects(writer.persist([{ ...a, text: "rejected" }]));
  items = [{ ...a, text: "another" }];
  revision++;
  await assert.rejects(writer.persist([]), /conflict/);
  assert.equal(items[0].text, "another");
});
test("clearing a saved draft survives a failed write and rebind without deleting newer edits", async () => {
  const bind = { group: "g", thread: "t", workspace: "/tmp/project" };
  const clears = new Map<string, { revision?: number }>();
  let text = "draft",
    revision = 1,
    offline = false;
  const client = {
    workspace: bind.workspace,
    connectionGuard: () => () => true,
    command: async (c: CoraxCommand) => {
      assert(c.type === "desk.action");
      const q = c.request;
      if (q.kind === "resumeState")
        return {
          ok: true,
          desk: { ...bind, kind: q.kind, state: { seen: 0 }, text, revision },
        };
      assert(q.kind === "draft");
      if (offline) throw Error("offline");
      assert.equal(q.revision, revision);
      text = q.text;
      return {
        ok: true,
        desk: { ...bind, kind: q.kind, stored: true, revision: ++revision },
      };
    },
  } as unknown as CoraxRunnerClient;
  const make = () =>
    new ResumeWriter(
      client,
      bind,
      () => {},
      () => {},
      clears,
    );
  const first = make();
  await first.load();
  offline = true;
  first.change("");
  await new Promise<void>((r) => setImmediate(r));
  offline = false;
  assert.equal((await make().load()).text, "");
  assert.equal(text, "");
  text = "draft 2";
  revision++;
  const next = make();
  await next.load();
  offline = true;
  next.change("");
  await new Promise<void>((r) => setImmediate(r));
  offline = false;
  text = "other editor";
  revision++;
  assert.equal((await make().load()).text, "other editor");
  assert.equal(text, "other editor");
  // The old binding never received its initial revision. A fresh reader must
  // not assume that the still-visible text belongs to the failed clear.
  make().change("");
  assert.equal((await make().load()).text, "other editor");
  assert.equal(text, "other editor");
});
test("handoff shares the budget across all sources and cannot silently drop a source label", () => {
  const sources = [
    { label: "First v1", text: "a".repeat(8100) + "endA" },
    { label: "第二份 v2", text: "文本🧭".repeat(2500) + "endB" },
  ];
  const { preview, truncated } = packTransfer(sources, [], "transfer", 8192);
  assert(truncated);
  assert.match(preview, /First v1: …a+endA/);
  assert.match(preview, /第二份 v2: ….*endB/u);
  assert(!/[\uD800-\uDFFF]/u.test(preview));
  assert.equal(
    packTransfer(
      sources,
      Array(6).fill({
        version: 1,
        kind: "message",
        label: "ref",
        text: "other",
      }),
      "transfer",
      8192,
    ).preview,
    "",
  );
});
test("stack links preserve Windows subdirectories and reject out-of-project absolute locations", () => {
  assert.deepEqual(
    locations(
      String.raw`at (C:\Repo\src\index.ts:42:3) D:\other\index.ts:1:2 src\main.ts:8`,
      String.raw`c:\repo`,
    ),
    ["src/index.ts:42:3", "src/main.ts:8"],
  );
  assert.deepEqual(
    locations(
      String.raw`(C:\Repos\my app\src\a.ts:4) (D:\other project\a.ts:7)`,
      String.raw`c:\repos\my app`,
    ),
    ["src/a.ts:4"],
  );
  assert.deepEqual(
    locations(
      "(/outside/index.ts:42) /repo/sub/文件.ts#L12 ./src/a.ts:9 ../x.ts:3",
      "/repo",
    ),
    ["sub/文件.ts:12", "src/a.ts:9"],
  );
});
