import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../../apps/runner/src/isolation/manifest.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { projectRoot } from "../../apps/runner/src/config/index.js";
import { paymentFiles } from "../../apps/runner/test/fixtures/payment-files.js";
import { exportsAt, verifyPaymentResults } from "./payment-results.js";

// Only the outer probe runs tests. Load the fixed bytes, not a path that could
// be swapped between the last identity check and module evaluation.
export function testPayment(cwd: string, v2: boolean) {
  const modules = Object.fromEntries(
    Object.entries(paymentFiles(v2)).map(([name, text]) => [
      pathToFileURL(join(cwd, name)).href,
      text,
    ]),
  );
  const preload = `import {registerHooks} from 'node:module';
    const files = new Map(Object.entries(${JSON.stringify(modules)}));
    registerHooks({load(url, context, next) {
      if (url === 'node:test' || url === 'node:assert/strict') return next(url, context);
      if (!files.has(url)) throw new Error('unexpected_payment_module');
      return {format:'module', source:files.get(url), shortCircuit:true};
    }});`;
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "data:text/javascript;base64," + Buffer.from(preload).toString("base64"),
      "--test",
      "--test-reporter=tap",
      "payment.test.mjs",
    ],
    { cwd, env: {}, encoding: "utf8", timeout: 10000, maxBuffer: 65536 },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, v2 ? 0 : 1);
  assert.deepEqual(result.stdout.match(/^(?:not )?ok .*$/gm), [
    "ok 1 - signature",
    "ok 2 - first",
    (v2 ? "" : "not ") + "ok 3 - duplicate",
  ]);
  assert.match(result.stdout, v2 ? /^# fail 0$/m : /^# fail 1$/m);
  if (!v2) {
    assert.match(result.stdout, /expected: 'duplicate'/);
    assert.match(result.stdout, /actual: 'ok'/);
  }
  console.log("payment node_test", v2 ? "V2" : "V1", {
    exit: result.status,
    passed: v2 ? 3 : 2,
    failed: v2 ? 0 : 1,
  });
}

export function verifyHistoryAssets(workspace: string, database: string) {
  const corax = join(workspace, ".corax");
  const data = join(corax, "data");
  const parent = dirname(database);
  assert(
    lstatSync(corax).isDirectory() &&
      realpathSync(corax) === corax &&
      lstatSync(data).isDirectory() &&
      realpathSync(data) === data &&
      readdirSync(data).length === 1 &&
      readdirSync(data)[0] === basename(parent) &&
      lstatSync(parent).isDirectory() &&
      realpathSync(parent) === parent,
  );
  const names = readdirSync(parent);
  assert(names.includes("asset-manifest.json"));
  assert(names.includes("history.sqlite"));
  for (const name of names) {
    assert(
      name === "asset-manifest.json" ||
        name === "history.sqlite" ||
        name === "history.sqlite-wal" ||
        name === "history.sqlite-shm" ||
        /^backup-[a-f0-9-]{36}\.sqlite(?:\.json)?$/.test(name) ||
        /^report-[a-f0-9-]{36}\.(?:mmd|svg)(?:\.receipt)?$/.test(name),
    );
    const info = lstatSync(join(parent, name));
    assert(
      info.isFile() &&
        info.nlink === 1 &&
        realpathSync(join(parent, name)) === join(parent, name),
    );
  }
  const receipt = JSON.parse(
    readFileSync(join(parent, "asset-manifest.json"), "utf8"),
  );
  assert(
    receipt.schemaVersion === 1 &&
      receipt.workspaceId === basename(parent) &&
      receipt.owner === "user_data" &&
      receipt.userData === true &&
      Array.isArray(receipt.assets) &&
      receipt.assets.length === 3 &&
      receipt.assets.every(
        (asset: unknown) =>
          asset &&
          typeof asset === "object" &&
          (asset as { status?: unknown }).status === "created",
      ),
  );
}

export function paymentProject(initial: DevInstance) {
  const { workspace, instanceId, instanceDir, coraxVersion } = initial.manifest;
  const root = lstatSync(workspace);
  const database = workspaceDatabasePath(projectRoot(), workspace);
  assert(
    /^dev-window-probe-[a-f0-9-]{36}$/.test(instanceId) &&
      workspace === join(instanceDir, "workspace") &&
      !existsSync(dirname(database)),
  );
  let instance = initial,
    index = 0;
  const selected: string[] = [];
  const owned = new Map<
    string,
    { fd: number; text: string; assetId: string }
  >();
  function verify() {
    const dir = lstatSync(workspace);
    assert(
      dir.isDirectory() &&
        dir.dev === root.dev &&
        dir.ino === root.ino &&
        realpathSync(workspace) === workspace,
    );
    const expected = [...owned.keys()];
    if (existsSync(join(workspace, ".corax"))) {
      verifyHistoryAssets(workspace, database);
      expected.push(".corax");
    }
    assert.deepEqual(readdirSync(workspace).sort(), expected.sort());
    for (const [name, { fd, text }] of owned) {
      const path = join(workspace, name),
        entry = lstatSync(path),
        held = fstatSync(fd);
      assert(
        entry.isFile() &&
          entry.nlink === 1 &&
          entry.dev === held.dev &&
          entry.ino === held.ino &&
          entry.size === Buffer.byteLength(text),
      );
      assert(readFileSync(path).equals(Buffer.from(text)));
    }
  }
  verify();
  function put(name: string, text: string) {
    verify();
    let file = owned.get(name);
    if (!file) {
      const assetId =
          instanceId + (index === 1 ? ":resumed-payment-" : ":payment-") + name,
        locator = join(workspace, name);
      instance = registerAsset(instance, {
        assetId,
        assetType: "fixture_source",
        scope: "app",
        locator,
        createdBy: "corax/" + coraxVersion,
        createdAt: new Date().toISOString(),
        owner: "corax_owned",
        creationIntentId: assetId,
        dependencies: [instanceId + ":workspace"],
        cleanupPolicy: "verify_inode_and_fixture_then_unlink",
        userData: false,
        secretBearing: false,
        status: "planned",
      });
      const fd = openSync(locator, "wx+", 0o600);
      file = { fd, text: "", assetId };
      owned.set(name, file);
      const { dev, ino } = fstatSync(fd);
      instance = updateAsset(instance, assetId, {
        status: "created",
        expectedIdentity: { device: dev, inode: ino },
      });
      verify();
    } else {
      assert(
        index === 1 && (name === "service.mjs" || name === ".payment-result"),
      );
      ftruncateSync(file.fd, 0);
    }
    assert.equal(writeSync(file.fd, text, 0, "utf8"), Buffer.byteLength(text));
    file.text = text;
    verify();
  }
  function release() {
    verify();
    for (const [name, { assetId, fd }] of owned) {
      verify();
      unlinkSync(join(workspace, name));
      owned.delete(name);
      closeSync(fd);
      instance = updateAsset(instance, assetId, { status: "removed" });
    }
    verify();
  }
  return {
    pause() {
      assert.equal(index, 1);
      assert.equal(selected.length, 4);
      assert.deepEqual([...selected].sort(), exportsAt(database));
      release();
    },
    resume() {
      assert.equal(index, 1);
      assert.equal(owned.size, 0);
      for (const [name, text] of Object.entries(paymentFiles()))
        put(name, text);
      put(".payment-result", "1");
    },
    exported(name: string) {
      selected.push(name);
    },
    stage(name: string) {
      assert.equal(name, ["ready", "first", "second", "passed"][index]);
      verify();
      if (index < 2) {
        const v2 = index === 1,
          files = paymentFiles(v2);
        if (v2) {
          assert.equal(selected.length, 4);
          assert.deepEqual([...selected].sort(), exportsAt(database));
          put("service.mjs", files["service.mjs"]);
        } else
          for (const [file, text] of Object.entries(files)) put(file, text);
        testPayment(workspace, v2);
        verify();
        put(".payment-result", v2 ? "V2" : "1");
      }
      index++;
    },
    verifyResults(resumed: boolean) {
      assert.equal(index, 4);
      verify();
      verifyPaymentResults(database, selected, resumed);
    },
    close(retain: boolean) {
      try {
        if (!retain) release();
        return instance;
      } finally {
        for (const { fd } of owned.values()) closeSync(fd);
      }
    },
  };
}
