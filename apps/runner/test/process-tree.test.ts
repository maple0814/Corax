import assert from "node:assert/strict";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { CodexAppServer } from "../src/codex/app-server.js";
import {
  executableCandidates,
  stopProcessTree,
} from "../src/codex/process-tree.js";
import { createDevInstance } from "../src/isolation/manifest.js";
import { startRunnerServer } from "../src/server/index.js";

test("Windows resolves only native executables without using the selected project as PATH", () => {
  const cwd = "D:\\用户项目";
  const env = { Path: '.;bin;;"C:\\Program Files\\工具";D:\\tools' };
  assert.deepEqual(executableCandidates("codex", env, cwd, "win32"), [
    "C:\\Program Files\\工具\\codex.exe",
    "D:\\tools\\codex.exe",
  ]);
  const absolute = "D:\\工具 目录\\codex.EXE";
  assert.deepEqual(executableCandidates(absolute, env, cwd, "win32"), [
    absolute,
  ]);
  for (const name of ["codex.cmd", "codex.bat", "codex.ps1"])
    assert.deepEqual(executableCandidates(name, env, cwd, "win32"), []);
  assert.deepEqual(
    executableCandidates(
      "codex",
      { PATH: ".::bin:/usr/bin" },
      "/project",
      "darwin",
    ),
    ["/usr/bin/codex"],
  );
});

test("a missed signal needs a confirmed exit; never retry the signal", async () => {
  const cases = [true, false].map(async (exits) => {
    const signals: unknown[] = [];
    const child = {
      pid: 501,
      stdin: new PassThrough(),
      exitCode: null as number | null,
      signalCode: null,
      kill: (signal?: NodeJS.Signals | number) => {
        signals.push(signal);
        if (exits) setImmediate(() => (child.exitCode = 0));
        return false;
      },
    };
    const stopped = await stopProcessTree(
      child,
      {
        pid: child.pid,
        parentPid: process.pid,
        processGroupId: null,
        startedAt: new Date().toISOString(),
        cwd: "fixture",
        executable: "fixture",
        version: "unknown",
      },
      [],
    );
    assert(child.stdin.writableEnded);
    assert.deepEqual(signals, ["SIGTERM"]);
    return stopped;
  });
  assert.deepEqual(await Promise.all(cases), [true, false]);
});

for (const stubborn of [false, true]) {
  test(
    `verified descendant: ${stubborn ? "forced exit retains recovery receipt" : "TERM completes cleanly"}`,
    { skip: process.platform === "win32", timeout: 10000 },
    async () => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-group-")));
      const executable = join(root, "fake-codex");
      writeFileSync(
        executable,
        `#!/usr/bin/env node
const { spawn } = require("node:child_process");
const input = require("node:readline").createInterface({ input: process.stdin });
input.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") {
    const worker = spawn(process.execPath, ["-e", "${stubborn ? "process.on('SIGTERM', () => {});" : ""}process.stdout.write('ready');setTimeout(() => process.exit(0), 7500);"],{stdio:["ignore","pipe","ignore"]});
    worker.stdout.once("data", () => {
      process.stdout.write(JSON.stringify({id:message.id,result:{userAgent:"codex/0.177.4"}})+"\\n");
    });
  }
});
input.on("close", () => process.exit(0));
`,
        { mode: 0o700 },
      );
      const instance = createDevInstance({
        projectRoot: root,
        workspace: root,
        coraxVersion: "0.1.0",
      });
      const codex = new CodexAppServer({
        cwd: root,
        executable,
        env: { PATH: process.env.PATH },
      });
      try {
        const runner = await startRunnerServer({
          instance,
          workspace: root,
          requestedPort: 0,
          codex,
        });
        const pgid = codex.identity?.processGroupId;
        assert.ok(pgid && pgid === codex.identity?.pid);
        const leaderExit = once(codex, "exit");
        const close = runner.close();
        assert.equal(close, runner.close());
        await leaderExit;
        assert.equal(process.kill(-pgid, 0), true);
        if (stubborn) {
          await assert.rejects(close, /did not stop cleanly/);
          assert.equal(
            JSON.parse(readFileSync(instance.manifestPath, "utf8"))
              .cleanupFailure.status,
            "PARTIAL",
          );
        } else {
          await close;
          assert.equal(existsSync(instance.manifestPath), false);
        }
        assert.throws(() => process.kill(-pgid, 0), { code: "ESRCH" });
      } finally {
        await codex.stop();
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
}
