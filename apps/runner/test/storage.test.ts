import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  type CoraxCommand,
} from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
  type Fixture,
} from "./fixtures/runner-server.js";
import {
  legacyWorkspaceDatabasePath,
  providerDatabasePath,
  workspaceDatabasePath,
} from "../src/persistence/session-repository.js";
import { Journal } from "../src/extensions/journal.js";
import { MemoryStore, memoryPath } from "../src/memory/store.js";

const clear = { type: "storage.clear", scope: "runtime_cache" } as const;
async function command(f: Fixture, id: string, command: CoraxCommand) {
  const result = await sendCommand(f, id, command);
  assert(isCoraxCommandResultEnvelope(result));
  assert(result.ok, result.error?.code);
  return result;
}
async function storage(f: Fixture) {
  const result = await command(f, "stats", { type: "storage.info" });
  assert(result.storage);
  return result.storage;
}
function snapshot(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) => {
      const path = join(file.parentPath, file.name);
      return [
        path,
        createHash("sha256").update(readFileSync(path)).digest("hex"),
      ];
    })
    .sort();
}

test("storage uses workspace history and separate settings roots, counts sidecars and never writes during cleanup", async (t) => {
  const f = await openFixture();
  t.after(() => f.close());
  const history = workspaceDatabasePath(f.workspace);
  const settings = legacyWorkspaceDatabasePath(f.projectRoot, f.workspace);
  const providers = providerDatabasePath(f.projectRoot);
  const paths = [
    history,
    memoryPath(settings),
    providers,
    join(dirname(settings), "extensions", "registry.sqlite"),
  ];
  const first = await storage(f);
  assert.deepEqual(
    first.locations.map((item) => item.path),
    paths,
  );
  for (const item of first.locations) {
    assert.equal(item.available, existsSync(item.path));
  }
  assert.equal(first.locations[1].available, false);
  new MemoryStore(memoryPath(settings)).close();
  new Journal(settings).close();
  await command(f, "providers", { type: "provider.manage", action: "list" });
  const { sessionId, threadId } = await command(f, "create", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await command(f, "turn", {
    type: "turn.send",
    text: "review",
    sessionId,
  });
  assert.equal(
    (await sendCommand(f, "busy", clear)).error?.code,
    "storage_busy",
  );
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  const source = "function total() { return 123; }\n";
  writeFileSync(join(f.workspace, "price.js"), source);
  const generate = {
    type: "diagram.generate",
    basis: "latest",
    sessionId,
    files: ["price.js"],
  } as const;
  await command(f, "diagram", { ...generate, files: [...generate.files] });
  f.codex.models = [
    {
      id: "gpt-test",
      name: "测试",
      efforts: ["high"],
      defaultEffort: "high",
      isDefault: true,
    },
  ];
  await command(f, "models", { type: "models.list" });
  const { backupName } = await command(f, "backup", { type: "history.backup" });
  assert(backupName && existsSync(join(dirname(history), backupName)));
  writeFileSync(paths[3] + "-journal", "journal");
  const before = await storage(f);
  for (const item of before.locations) {
    assert(item.available);
    assert.equal(
      item.bytes,
      ["", "-wal", "-shm", "-journal"].reduce(
        (n, suffix) =>
          n +
          (statSync(item.path + suffix, { throwIfNoEntry: false })?.size ?? 0),
        0,
      ),
    );
  }
  const bytes =
    Buffer.byteLength(JSON.stringify(f.codex.models)) +
    Buffer.byteLength(source);
  assert.deepEqual(before.runtimeCache, { clearable: true, bytes, entries: 2 });
  const files = snapshot(f.projectRoot);
  const receipt = await command(f, "clear", clear);
  assert.deepEqual(receipt.storageClear, {
    scope: "runtime_cache",
    bytes,
    entries: 2,
  });
  assert.deepEqual((await storage(f)).runtimeCache, {
    clearable: true,
    entries: 0,
    bytes: 0,
  });
  assert.equal((await command(f, "again", clear)).storageClear?.entries, 0);
  assert.deepEqual(snapshot(f.projectRoot), files);
  writeFileSync(join(f.workspace, "price.js"), source.replace("123", "456"));
  await command(f, "redraw", { ...generate, files: [...generate.files] });
  assert.equal((await storage(f)).runtimeCache.entries, 1);
  assert.deepEqual(await command(f, "clear", clear), receipt);
  assert.equal((await storage(f)).runtimeCache.entries, 1);
  await command(f, "selected", {
    type: "turn.send",
    text: "continue",
    sessionId,
    selection: { id: "gpt-test", effort: "high" },
  });
  assert.equal(f.codex.selections.at(-1)?.id, "gpt-test");
  assert.equal((await storage(f)).runtimeCache.entries, 2);
});

test("a global .corax projectRoot does not create a nested .corax data directory", () => {
  const parent = mkdtempSync(join(tmpdir(), "corax-global-root-"));
  const root = join(parent, ".corax");
  const workspace = join(parent, "workspace");
  mkdirSync(root);
  mkdirSync(workspace);
  try {
    const history = workspaceDatabasePath(root, workspace);
    assert.equal(history.includes(`${join(".corax", ".corax")}`), false);
    assert.equal(history.startsWith(join(root, "data")), true);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("while model discovery is pending clear is refused, after Codex exits storage remains read only", async (t) => {
  const f = await openFixture();
  t.after(() => f.close());
  let begun!: () => void, finish!: () => void;
  const start = new Promise<void>((resolve) => {
    begun = resolve;
  });
  const end = new Promise<void>((resolve) => {
    finish = resolve;
  });
  f.codex.listModels = async () => {
    begun();
    await end;
    return [{ id: "test", name: "Test", isDefault: true, efforts: [] }];
  };
  const pending = sendCommand(f, "models", { type: "models.list" });
  await start;
  const result = await sendCommand(f, "busy", clear);
  finish();
  assert((await pending).ok);
  assert.equal(result.error?.code, "storage_busy");
  f.codex.emit("exit", { code: 23, signal: null });
  assert.equal((await storage(f)).runtimeCache.clearable, false);
  assert.equal(
    (await sendCommand(f, "unavailable", clear)).error?.code,
    "codex_process_exited",
  );
});
