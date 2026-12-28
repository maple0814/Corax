import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { record } from "@corax/protocol";
import {
  CodexAppServer,
  type CodexRequestMethod,
} from "../src/codex/app-server.js";

test("method observation covers native history requests, omits parameters and can reject before the wire", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-method-test-")));
  copyFileSync(
    new URL("./fixtures/codex-stdio.mjs", import.meta.url),
    join(root, "app-server"),
  );
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
  const capture = join(root, "requests.jsonl");
  class SyntheticDomain extends CodexAppServer {
    protected override resolveDomain() {
      return "codex:" + "a".repeat(32);
    }
  }
  const codex = new SyntheticDomain({
    cwd: root,
    executable: process.execPath,
    nativeHistory: true,
    env: { CORAX_CAPTURE_PATH: capture, CORAX_APP_SERVER_TEST_MODE: "success" },
  });
  const observed: CodexRequestMethod[] = [];
  const blocked = new Error("blocked_by_probe");
  const listener = (event: CodexRequestMethod) => {
    assert.deepEqual(Object.keys(event).sort(), ["method", "version"]);
    assert.equal(event.version, 1);
    observed.push(event);
    if (event.method.startsWith("thread/")) throw blocked;
  };
  codex.on("requestMethod", listener);
  try {
    await codex.start();
    assert(codex.history);
    await assert.rejects(
      codex.matchesThreadWorkspace("private-thread", root),
      (error) => error === blocked,
    );
    await assert.rejects(codex.history.list(), (error) => error === blocked);
    const methods = readFileSync(capture, "utf8")
      .trim()
      .split("\n")
      .map((line) => {
        const value: unknown = JSON.parse(line);
        assert(record(value));
        return value.method;
      });
    assert(
      !methods.some((m) => typeof m === "string" && m.startsWith("thread/")),
    );
    assert.equal(observed.filter((e) => e.method === "thread/list").length, 2);
    assert.equal(observed[0].method, "initialize");
    codex.off("requestMethod", listener);
    assert.equal((await codex.listModels()).length, 1);
    assert(await codex.stop());
    assert(!codex.isRunning);
  } finally {
    codex.off("requestMethod", listener);
    await codex.stop();
    rmSync(root, { recursive: true, force: true });
  }
});
