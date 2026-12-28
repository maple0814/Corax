// The pinned Git revision predates the 0.9 settings supplement. These are
// explicitly synthetic sidecars, never taken from an installed application.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { defaultPolicy, remoteRef } from "@corax/protocol";
import { DatabaseAssets } from "../apps/runner/src/persistence/database-assets.ts";
import { ProviderStore } from "../apps/runner/src/providers/store.ts";
import { Providers } from "../apps/runner/src/providers/service.ts";
import { defaultPreferences } from "../apps/desktop-ui/src/features/preferences/model.ts";
import {
  readDesktopPreferences,
  writeDesktopPreferences,
} from "../apps/desktop-ui/src/features/preferences/storage.ts";

const settingsPath = (history) =>
  join(dirname(history), "providers", "settings.sqlite");
function checkAssets(path) {
  const manifest = JSON.parse(
    readFileSync(join(dirname(path), "asset-manifest.json"), "utf8"),
  );
  assert.equal(manifest.owner, "user_data");
  assert.equal(manifest.userData, true);
  assert.equal(manifest.secretBearing, false);
  assert.deepEqual(
    manifest.assets,
    ["database", "wal", "shm"].map((kind) => ({
      assetType: `sqlite_${kind}`,
      locator: kind === "database" ? path : `${path}-${kind}`,
      status: "created",
      cleanupPolicy: "retain_until_user_data_delete",
    })),
  );
}

export function checkHistoryAlone(history) {
  checkAssets(history);
  assert(!existsSync(dirname(settingsPath(history))));
}

function seedRoles(history, provider, roles) {
  const path = settingsPath(history);
  const assets = new DatabaseAssets(path);
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE connection(id TEXT PRIMARY KEY, body TEXT NOT NULL, phase TEXT NOT NULL CHECK (phase IN ('planned','active','removing')));
      CREATE TABLE roles(singleton INTEGER PRIMARY KEY CHECK(singleton=1), plan TEXT NOT NULL, exec TEXT NOT NULL);`);
    db.prepare("INSERT INTO connection VALUES(?,?,'active')").run(
      provider.id,
      JSON.stringify(provider),
    );
    db.prepare("INSERT INTO roles VALUES(1,?,?)").run(roles.plan, roles.exec);
    assets.writeAssetReceipt("created");
  } finally {
    db.close();
  }
}

function inspectSettings(history, expected) {
  let contacts = 0;
  const deny = () => {
    contacts++;
    throw new Error("unexpected_connection");
  };
  const service = new Providers(history, deny, deny);
  try {
    assert.deepEqual(service.settings(), expected);
    assert.deepEqual(service.policy(), defaultPolicy);
    assert.equal(service.policy().mode, "suggest");
    assert.equal(service.policy().reporter, undefined);
  } finally {
    service.close();
  }
  assert.equal(contacts, 0);
  const path = settingsPath(history);
  checkAssets(path);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM main_agent").get().n, 0);
    for (const name of ["connection", "roles", "agent_policy"]) {
      const n = db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get().n;
      assert.equal(n, name === "agent_policy" ? 0 : expected.providers.length);
    }
  } finally {
    db.close();
  }
}

function checkPreferences(roles) {
  const key = ["corax", "desktop", "preferences", "v1"].join(".");
  const data = new Map([["unrelated", "keep"]]);
  let writes = 0;
  const store = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      writes++;
      data.set(k, v);
    },
  };
  assert.deepEqual(readDesktopPreferences(store), {
    preferences: defaultPreferences,
    failed: false,
  });
  const general = {
    language: "en-US",
    timeFormat: "24-hour",
    sendShortcut: "mod-enter",
    sessionSort: "oldest",
    confirmStop: true,
    showCompleted: false,
  };
  const appearance = { theme: "dark", codeSize: 16, palette: "forest" };
  const original = JSON.stringify({ schemaVersion: 1, general, appearance });
  data.set(key, original);
  const expected = {
    general: { ...defaultPreferences.general, ...general },
    appearance: { ...defaultPreferences.appearance, ...appearance },
  };
  for (let i = 0; i < 2; i++)
    assert.deepEqual(readDesktopPreferences(store), {
      preferences: expected,
      failed: false,
    });
  assert.equal(writes, 0);
  assert.equal(data.get(key), original);
  assert(
    writeDesktopPreferences(
      { ...expected, general: { ...expected.general, ...roles, mode: "auto" } },
      store,
    ),
  );
  assert.equal(writes, 1);
  assert.equal(data.size, 2);
  assert.equal(data.get("unrelated"), "keep");
  assert.deepEqual(JSON.parse(data.get(key)), {
    schemaVersion: 1,
    ...expected,
  });
}

function checkAccounts(provider, history, other) {
  // Compare opaque identities in memory; never access the OS credential store.
  const accounts = [];
  const vault = (account) => {
    accounts.push(account);
    return { getPassword: () => null };
  };
  for (const path of [history, history, other]) {
    const db = new ProviderStore(path, vault);
    try {
      assert.throws(() => db.key(provider), /provider_vault/);
    } finally {
      db.close();
    }
  }
  assert.equal(accounts.length, 3);
  assert(accounts[0] === accounts[1] && accounts[0] !== accounts[2]);
}

export function checkSupplement(history, withRoles, upgrade) {
  const provider = {
    id: randomUUID(),
    name: "Fixture",
    baseUrl: "https://fixture.invalid/v1",
    models: ["a", "b"],
  };
  const roles = {
    plan: remoteRef(provider.id, "a"),
    exec: remoteRef(provider.id, "b"),
  };
  seedRoles(withRoles, provider, roles);
  checkPreferences({ ...roles, main: roles.exec });
  for (let round = 0; round < 2; round++) {
    upgrade();
    inspectSettings(history, {
      plan: "",
      exec: "",
      providers: [],
      pending: false,
    });
    inspectSettings(withRoles, {
      ...roles,
      providers: [provider],
      pending: false,
    });
  }
  const deny = () => {
    throw new Error("unexpected_access");
  };
  const store = new ProviderStore(withRoles, deny);
  try {
    store.main("codex");
  } finally {
    store.close();
  }
  const reopened = new ProviderStore(withRoles, deny);
  try {
    assert.deepEqual(reopened.read(), {
      ...roles,
      main: "codex",
      providers: [provider],
      pending: false,
    });
  } finally {
    reopened.close();
  }
  inspectSettings(history, {
    plan: "",
    exec: "",
    providers: [],
    pending: false,
  });
  checkAccounts(provider, withRoles, history);
}
