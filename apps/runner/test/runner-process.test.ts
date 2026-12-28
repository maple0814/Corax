import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { projectRoot } from "../src/config/index.js";

for (const mode of ["startup-eof", "repeated-signal", "crash"] as const) {
  test(
    `supervised Runner ${mode} exits without falling through to isolated mode`,
    { skip: process.platform === "win32", timeout: 12000 },
    async () => {
      const root = mkdtempSync(join(tmpdir(), "corax-runner-eof-"));
      const id = `dev-test-${randomUUID()}`;
      const dir = join(projectRoot(), ".corax/dev", id);
      const path = join(dir, "manifest.json");
      writeFileSync(
        join(root, "codex"),
        `#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"method":"initialize"'*)
      ${mode === "startup-eof" ? "continue" : `printf '%s\\n' '{"id":1,"result":{"userAgent":"codex/0.177.4"}}'`}
      ;;
    *'"method":"initialized"'*)
      ${mode === "crash" && process.platform !== "darwin" ? "sleep 1; exit 23" : "continue"}
      ;;
    *'"method":"collaborationMode/list"'*)
      printf '%s\\n' '{"id":2,"result":{"data":[{"mode":"plan"},{"mode":"default"}]}}'
      ${mode === "crash" ? "sleep 1; exit 23" : "continue"}
      ;;
  esac
done
`,
        { mode: 0o700 },
      );
      const child = spawn(
        process.execPath,
        [
          "--disable-warning=ExperimentalWarning",
          "--import",
          "tsx",
          "apps/runner/src/main.ts",
          "--serve",
          "--supervised",
          "--workspace",
          root,
          "--instance-id",
          id,
        ],
        {
          cwd: projectRoot(),
          env: { PATH: `${root}:/bin:/usr/bin`, CORAX_RUNNER_PORT: "0" },
          stdio: "pipe",
          shell: false,
        },
      );
      const closed = once(child, "close");
      let out = "";
      let err = "";
      child.stdout.on("data", (data) => {
        out += data;
      });
      child.stderr.on("data", (data) => {
        err += data;
      });
      const timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGTERM");
      }, 8000);
      try {
        const deadline = Date.now() + 6000;
        let pgid: number | undefined;
        while (Date.now() < deadline) {
          if (existsSync(path)) {
            const assets = JSON.parse(readFileSync(path, "utf8"))
              .assets as Array<{
              assetType: string;
              expectedIdentity?: { processGroupId?: number };
            }>;
            pgid = assets.find((a) => a.assetType === "process")
              ?.expectedIdentity?.processGroupId;
            if (
              pgid &&
              (mode === "startup-eof" || out.includes("runner_ready"))
            )
              break;
          }
          await delay(20);
        }
        assert.ok(pgid && pgid > 1);
        if (mode === "startup-eof") child.stdin.end();
        if (mode === "repeated-signal") {
          child.kill("SIGINT");
          child.kill("SIGTERM");
        }
        const [code, signal] = await closed;
        assert.equal(code, mode === "crash" ? 1 : 0);
        assert.equal(signal, null);
        assert.equal(
          err,
          mode === "crash"
            ? "Corax dev-isolated runner error: codex_process_exited\n"
            : "",
        );
        assert.equal(out.includes(root), false);
        assert.doesNotMatch(out, /task0|manifestPath/);
        assert.equal(existsSync(dir), false);
        assert.throws(() => process.kill(-pgid, 0), { code: "ESRCH" });
        if (mode !== "startup-eof") {
          const { port } = JSON.parse(out);
          await assert.rejects(fetch(`http://127.0.0.1:${port}/health`));
        }
      } finally {
        clearTimeout(timer);
        child.stdin.end();
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGTERM");
        await closed;
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
}
