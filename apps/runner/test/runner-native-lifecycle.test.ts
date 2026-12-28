import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { AppServerIdentity } from "../src/codex/app-server.js";
import { createDevInstance } from "../src/isolation/manifest.js";
import { workspaceDatabasePath } from "../src/persistence/session-repository.js";
import { startRunnerServer } from "../src/server/index.js";
import { FakeCodex } from "./fixtures/runner-server.js";

for (const clean of [false, true]) {
  test(`startup rollback records native identity before handshake and retains ownership when stop clean=${clean}`, async () => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "corax-native-startup-")),
    );
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const instance = createDevInstance({
      projectRoot: root,
      workspace,
      coraxVersion: "0.9.0",
      instanceId: "dev-start-boundary",
    });
    const inspect = () => {
      const db = new DatabaseSync(workspaceDatabasePath(root, workspace), {
        readOnly: true,
      });
      try {
        return db
          .prepare("SELECT status,identity_json FROM runner_process")
          .get()!;
      } finally {
        db.close();
      }
    };
    class InitializingCodex extends FakeCodex {
      override async start(onSpawn?: (identity: AppServerIdentity) => void) {
        assert.equal(
          JSON.parse(String(inspect().identity_json)).nativeStage,
          "spawning",
        );
        assert(onSpawn);
        onSpawn(this.identity);
        const identity = JSON.parse(String(inspect().identity_json));
        assert.equal(identity.nativeStage, "spawned");
        assert.equal(identity.pid, this.identity.pid);
        assert.equal(identity.processGroupId, this.identity.processGroupId);
        throw new Error("fixture_initialization_failed");
      }
    }
    const codex = new InitializingCodex();
    codex.stopResult = clean;
    try {
      await assert.rejects(
        startRunnerServer({ instance, workspace, codex, requestedPort: 0 }),
        /fixture_initialization_failed/,
      );
      assert.equal(codex.stopCalls, 1);
      assert.equal(inspect().status, clean ? "exited" : "running");
      assert.equal(existsSync(instance.manifestPath), !clean);
      const next = createDevInstance({
        projectRoot: root,
        workspace,
        coraxVersion: "0.9.0",
        instanceId: "dev-next-boundary",
      });
      if (clean) {
        const restarted = await startRunnerServer({
          instance: next,
          workspace,
          codex: new FakeCodex(),
          requestedPort: 0,
        });
        await restarted.close();
      } else {
        const candidate = new FakeCodex();
        await assert.rejects(
          startRunnerServer({
            instance: next,
            workspace,
            codex: candidate,
            requestedPort: 0,
          }),
          (error: unknown) =>
            error instanceof Error &&
            error.cause instanceof Error &&
            error.cause.message === "persistence_runner_already_active",
        );
        assert.equal(candidate.stopCalls, 0);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
