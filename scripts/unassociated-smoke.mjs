// macOS development window, real Runner, synthetic stdio agent, isolated user data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
const repo = fileURLToPath(new URL("../", import.meta.url));
const config = JSON.parse(
  readFileSync(join(repo, "src-tauri/tauri.conf.json"), "utf8"),
);
const windows = config.app.windows.map((w) => ({
  ...w,
  backgroundThrottling: "disabled",
  alwaysOnTop: true,
}));
function free(port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => server.close(resolve));
  });
}
assert.equal(process.platform, "darwin");
await Promise.all([free(4310), free(4173)]);
const parent = realpathSync(tmpdir());
const probe = join(parent, "dev-window-probe-" + randomUUID());
mkdirSync(probe, { mode: 0o700 });
const workspace = join(probe, "workspace");
mkdirSync(workspace);
const agent = join(probe, "codex");
copyFileSync(join(repo, "scripts/fixtures/unassociated-agent.mjs"), agent);
chmodSync(agent, 0o700);
let group;
for (const scenario of ["unassociated", "unassociated-reopen"]) {
  const result = spawnSync(
    "npm",
    [
      "run",
      "tauri:dev",
      "--",
      "--no-watch",
      "--config",
      JSON.stringify({ app: { windows } }),
      "--features",
      "desktop-smoke",
    ],
    {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: probe + delimiter + process.env.PATH,
        CORAX_SMOKE_CASE: scenario,
        CORAX_WORKSPACE: workspace,
        VITE_CORAX_WINDOW_TEST: "1",
      },
    },
  );
  const output = result.stdout + result.stderr;
  console.log(
    scenario,
    output
      .split("\n")
      .filter((line) => line.includes("CORAX_WINDOW"))
      .join("\n"),
  );
  assert.equal(result.status, 0, output.slice(-700));
  assert.match(output, /CORAX_WINDOW passed/);
  await Promise.all([free(4310), free(4173)]);
  const root = join(probe, ".corax");
  assert.deepEqual(readdirSync(workspace), []);
  assert.deepEqual(readdirSync(join(root, "instances")), [
    "unassociated-workspace",
  ]);
  if (existsSync(join(root, "dev")))
    assert.deepEqual(readdirSync(join(root, "dev")), []);
  const db = new DatabaseSync(join(root, "data/unassociated/history.sqlite"), {
    readOnly: true,
  });
  try {
    const rows = db.prepare("SELECT conversation_id FROM conversation").all();
    assert.equal(rows.length, 1);
    group ??= rows[0].conversation_id;
    assert.equal(rows[0].conversation_id, group);
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM turn WHERE status='completed'")
        .get().n,
      scenario === "unassociated" ? 1 : 2,
    );
  } finally {
    db.close();
  }
}
assert.equal(realpathSync(probe), probe);
rmSync(probe, { recursive: true });
console.log(
  "unassociated desktop: same group, two completed turns, listeners closed",
);
