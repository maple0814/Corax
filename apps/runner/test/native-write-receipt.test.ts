import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import test from "node:test";
import { record } from "@corax/protocol";
import { CodexAppServer } from "../src/codex/app-server.js";
import { observeNativeWrite } from "../../../scripts/fixtures/native-write-observer.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
for (const isWrongScope of [false, true]) {
  test(`native write receipt offline integration, wrong scope ${isWrongScope}`, () => {
    const result = spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        "--import",
        "tsx",
        "scripts/codex-native-write-receipt.ts",
        "--synthetic",
        ...(isWrongScope ? ["--wrong-scope"] : []),
      ],
      { cwd: root, encoding: "utf8", timeout: 60_000, maxBuffer: 65536 },
    );
    assert(!result.error && !result.signal);
    assert.equal(result.status, isWrongScope ? 1 : 0);
    const lines = (result.stdout + result.stderr)
      .split("\n")
      .filter((l) => l.startsWith("{"));
    assert.equal(lines.length, 1);
    const value: unknown = JSON.parse(lines[0]);
    assert(
      record(value) &&
        Array.isArray(value.native) &&
        typeof value.project === "string",
    );
    assert(/^dev-write-receipt-[a-f0-9-]{36}$/.test(value.project));
    assert.equal(value.result, isWrongScope ? "failed" : "passed");
    const first: unknown = value.native[0];
    assert(record(first));
    assert.equal(first.invalid, isWrongScope);
    assert.equal(first.acceptedResponses, isWrongScope ? 0 : 1);
    assert.equal(value.runnerStopped, true);
    const receipt: unknown = JSON.parse(
      readFileSync(
        join(root, ".corax/dev", value.project, "runner-0.json"),
        "utf8",
      ),
    );
    assert(record(receipt) && Array.isArray(receipt.assets));
    for (const kind of ["loopback_listener", "process", "ephemeral_token"]) {
      const asset: unknown = receipt.assets.find(
        (a: unknown) => record(a) && a.assetType === kind,
      );
      assert(record(asset) && asset.status === "removed");
    }
    assert.deepEqual(first.methods, [
      "initialize",
      "collaborationMode/list",
      "model/list",
      "thread/start",
      "turn/start",
    ]);
    if (isWrongScope) {
      assert.equal(value.stage, "write");
      assert(
        !existsSync(
          join(root, ".corax/dev", value.project, "workspace/other.txt"),
        ),
      );
    } else {
      assert.equal(value.receiptChecks, 6);
      assert.equal(value.fileUnchanged, true);
      assert.equal(value.receiptTablesAndEventPrefixUnchanged, true);
      assert.equal(value.runnerStopped, true);
      const second: unknown = value.native[1];
      assert(record(second));
      assert.deepEqual(second.methods, [
        "initialize",
        "collaborationMode/list",
      ]);
      assert.equal(second.approvals, 0);
      assert.equal(second.files, 0);
    }
  });
}

test("reopened write observer refuses dispatch and native history before sending RPC", () => {
  for (const method of [
    "thread/start",
    "turn/start",
    "thread/list",
    "thread/read",
    "thread/resume",
  ]) {
    const codex = new CodexAppServer({ cwd: root, env: {} });
    const observed = observeNativeWrite(codex, root, 1);
    try {
      for (const method of ["initialize", "collaborationMode/list"])
        codex.emit("requestMethod", { version: 1, method });
      assert.throws(
        () => codex.emit("requestMethod", { version: 1, method }),
        /native_write_rpc_forbidden/,
      );
      assert.equal(observed.snapshot().invalid, true);
      assert.deepEqual(observed.snapshot().methods, [
        "initialize",
        "collaborationMode/list",
      ]);
    } finally {
      observed.close();
    }
  }
});

test("approval forwarding rechecks scope immediately before accept", () => {
  for (const mutation of ["extra-approval", "wrong-item", "patch-updated"]) {
    const codex = new CodexAppServer({ cwd: root, env: {} });
    let forwarded = 0;
    codex.respondToServerRequest = () => {
      forwarded++;
    };
    const observed = observeNativeWrite(codex, root, 0);
    const scope = { threadId: "native-thread", turnId: "native-turn" };
    const request = {
      id: 42,
      method: "item/fileChange/requestApproval",
      params: { ...scope, itemId: "file" },
    };
    try {
      codex.emit("notification", {
        method: "turn/started",
        params: { threadId: scope.threadId, turn: { id: scope.turnId } },
      });
      codex.emit("notification", {
        method: "item/started",
        params: {
          ...scope,
          item: {
            id: "file",
            type: "fileChange",
            status: "inProgress",
            changes: [
              {
                path: join(root, "corax-approval-probe.txt"),
                kind: { type: "add" },
              },
            ],
          },
        },
      });
      codex.emit("request", request);
      observed.check();
      if (mutation === "extra-approval")
        codex.emit("request", { ...request, id: 43 });
      else if (mutation === "patch-updated")
        codex.emit("notification", {
          method: "item/fileChange/patchUpdated",
          params: scope,
        });
      else
        codex.emit("notification", {
          method: "item/started",
          params: { ...scope, item: { id: "other", type: "commandExecution" } },
        });
      assert.throws(
        () => codex.respondToServerRequest(42, { decision: "accept" }),
        /native_write_observation_invalid/,
      );
      assert.equal(forwarded, 0);
      assert.equal(observed.snapshot().acceptedResponses, 0);
    } finally {
      observed.close();
    }
  }
});
