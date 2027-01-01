import assert from "node:assert/strict";
import test from "node:test";
import { discoveryKey } from "@corax/protocol";
import { inventoryKey } from "../src/features/extensions/use-inventory.js";
import { workbenchShortcut } from "../src/features/preferences/keyboard.js";
import {
  displayFingerprint,
  decodePreferencesJson,
  defaultPreferences,
  encodePreferences,
  themePresets,
} from "../src/features/preferences/model.js";
import {
  readDesktopPreferences,
  writeDesktopPreferences,
} from "../src/features/preferences/storage.js";
import {
  formatTimestamp,
  shouldSend,
} from "../src/features/preferences/runtime.js";

test("a new preference reader restores only the device UI fields and ignores unrelated data", () => {
  const data = new Map<string, string>([["other", "keep"]]);
  const store = () => ({
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => {
      data.set(name, value);
    },
  });
  const general = {
    ...defaultPreferences.general,
    language: "en-US" as const,
    confirmStop: true,
    autoOpenMonitor: true,
    showEndedAgents: false,
    showNativeChildren: false,
  };
  const appearance = {
    ...defaultPreferences.appearance,
    preset: "tide" as const,
    palette: "forest" as const,
    codeWrap: false,
    panelDuration: 375,
  };
  const mixed = {
    general: {
      ...general,
      projectPath: "private",
      monitorNotice: "private",
      selectedAgent: "private",
      threshold: 55,
    },
    appearance: { ...appearance, provider: "private" },
  };
  assert.equal(writeDesktopPreferences(mixed, store()), true);
  assert.equal(data.size, 2);
  assert.equal(data.get("other"), "keep");
  assert.ok(data.has(["corax", "desktop", "preferences", "v1"].join(".")));
  assert.doesNotMatch(encodePreferences(mixed), /private|threshold/);
  assert.deepEqual(readDesktopPreferences(store()), {
    preferences: { general, appearance },
    failed: false,
  });
  assert.ok(
    writeDesktopPreferences(
      { general, appearance: defaultPreferences.appearance },
      store(),
    ),
  );
  assert.deepEqual(readDesktopPreferences(store()).preferences, {
    general,
    appearance: defaultPreferences.appearance,
  });
});

test("theme presets round-trip independently of mode and accent and fall back for old settings", () => {
  const appearance = {
    ...defaultPreferences.appearance,
    theme: "dark" as const,
    palette: "rose" as const,
  };
  for (const preset of themePresets) {
    const saved = encodePreferences({
      ...defaultPreferences,
      appearance: { ...appearance, preset },
    });
    assert.deepEqual(decodePreferencesJson(saved).appearance, {
      ...appearance,
      preset,
    });
  }
  for (const preset of [undefined, "custom", ["grove"]]) {
    const saved = JSON.stringify({
      schemaVersion: 1,
      appearance: { ...appearance, preset },
    });
    assert.deepEqual(decodePreferencesJson(saved).appearance, appearance);
  }
});

test("invalid versions, malformed or oversized UTF-8 reset; invalid individual fields do not erase good ones", () => {
  const valid = {
    schemaVersion: 1,
    general: { language: "en-US" },
    appearance: {
      theme: "dark",
      glassOpacity: 41,
      codeSize: 99,
      reduceMotion: "false",
      interfaceFont: "url(example)",
    },
  };
  for (const raw of [
    "{",
    "null",
    "[]",
    JSON.stringify({ ...valid, schemaVersion: 2 }),
    JSON.stringify({ ...valid, unused: "字".repeat(2800) }),
  ])
    assert.deepEqual(decodePreferencesJson(raw), defaultPreferences);
  assert.deepEqual(decodePreferencesJson(JSON.stringify(valid)), {
    general: { ...defaultPreferences.general, language: "en-US" },
    appearance: { ...defaultPreferences.appearance, theme: "dark" },
  });
  const { general } = decodePreferencesJson(
    JSON.stringify({
      schemaVersion: 1,
      general: {
        autoOpenMonitor: "true",
        showEndedAgents: 0,
        showNativeChildren: false,
        showCompleted: false,
      },
    }),
  );
  assert.deepEqual(general, {
    ...defaultPreferences.general,
    autoOpenMonitor: false,
    showEndedAgents: true,
    showNativeChildren: false,
    showCompleted: false,
  });
});

test("storage denial is reported without throwing or claiming the preference was saved", () => {
  const fail = () => {
    throw new Error("denied");
  };
  const store = { getItem: fail, setItem: fail };
  assert.deepEqual(readDesktopPreferences(store), {
    preferences: defaultPreferences,
    failed: true,
  });
  assert.equal(writeDesktopPreferences(defaultPreferences, store), false);
});

test("Enter honors the chosen shortcut and never submits IME conversion or a newline", () => {
  const enter = {
    key: "Enter",
    keyCode: 13,
    isComposing: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ctrlKey: false,
    repeat: false,
  };
  assert.ok(shouldSend(enter, "enter"));
  assert.ok(!shouldSend(enter, "mod-enter"));
  for (const modifier of ["metaKey", "ctrlKey"])
    assert.ok(shouldSend({ ...enter, [modifier]: true }, "mod-enter"));
  for (const edit of [
    { keyCode: 229 },
    { isComposing: true },
    { repeat: true },
    { shiftKey: true },
    { altKey: true },
  ]) {
    assert.ok(!shouldSend({ ...enter, ...edit }, "enter"));
    assert.ok(!shouldSend({ ...enter, metaKey: true, ...edit }, "mod-enter"));
  }
});

test("12 and 24 hour settings override the UI locale for the same instant", () => {
  const date = new Date(2026, 5, 7, 18, 20).toISOString();
  assert.match(
    formatTimestamp(
      date,
      {
        ...defaultPreferences.general,
        language: "en-US",
        timeFormat: "24-hour",
      },
      true,
    ),
    /18:20/,
  );
  assert.match(
    formatTimestamp(
      date,
      {
        ...defaultPreferences.general,
        language: "en-US",
        timeFormat: "12-hour",
      },
      false,
    ),
    /6:20.*PM/,
  );
});

test("conversion, modal dialogs and already handled keys never reach the underlying workbench", () => {
  const layers = {
    modal: false,
    sidebar: false,
    prompts: false,
    search: false,
  };
  const base = {
    key: "Escape",
    keyCode: 27,
    isComposing: false,
    defaultPrevented: false,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
  };
  for (const [key, action] of [
    ["K", "palette"],
    ["n", "new"],
    ["f", "find"],
    [",", "settings"],
    ["Escape", "panel"],
  ] as const) {
    for (const mod of ["ctrlKey", "metaKey"]) {
      const event = { ...base, key, [mod]: key !== "Escape" };
      assert.equal(workbenchShortcut(event, layers), action);
      assert.equal(
        workbenchShortcut(event, { ...layers, modal: true }),
        undefined,
      );
      for (const blocked of [
        { keyCode: 229 },
        { isComposing: true },
        { defaultPrevented: true },
        { repeat: true },
      ])
        assert.equal(
          workbenchShortcut({ ...event, ...blocked }, layers),
          undefined,
        );
    }
  }
  const stacked = { ...layers, prompts: true, search: true, sidebar: true };
  assert.equal(workbenchShortcut(base, stacked), "sidebar");
  stacked.sidebar = false;
  assert.equal(workbenchShortcut(base, stacked), "prompts");
  stacked.prompts = false;
  assert.equal(workbenchShortcut(base, stacked), "search");
});

import { conversationPermissions } from "../src/features/workbench/conversation-permissions.js";
test("new defaults do not change existing conversations or elevate legacy and damaged choices", () => {
  const rows = new Map<string, string>();
  const store = {
    getItem: (k: string) => rows.get(k) ?? null,
    setItem: (k: string, v: string) => {
      rows.set(k, v);
    },
  };
  const a = conversationPermissions("A", store);
  const b = conversationPermissions("B", store);
  assert(a.save("auto-accept-edits"));
  assert(a.runtime("A", "instance").set(true));
  assert(
    conversationPermissions("A", store).runtime("A", "instance").enabled(),
  );
  assert(!a.runtime("B", "instance").enabled());
  assert(!a.runtime("A", "replacement").enabled());
  assert(!b.runtime("A", "instance").enabled());
  const prefs = decodePreferencesJson(
    encodePreferences({
      ...defaultPreferences,
      general: {
        ...defaultPreferences.general,
        defaultPermission: "full-access",
      },
    }),
  );
  assert.equal(prefs.general.defaultPermission, "full-access");
  assert.equal(b.read(), "approval-required");
  assert(b.save(prefs.general.defaultPermission));
  assert.equal(conversationPermissions("A", store).read(), "auto-accept-edits");
  assert.equal(conversationPermissions("B", store).read(), "full-access");
  for (const key of rows.keys()) rows.set(key, "bypassPermissions");
  assert.equal(a.read(), "approval-required");
  assert(
    !conversationPermissions("C", {
      ...store,
      setItem: () => {
        throw Error("quota");
      },
    }).save("auto"),
  );
});

test("model display preferences only store bounded fingerprints and reject raw provider names", () => {
  const ids = Array.from({ length: 15 }, (_, i) =>
    displayFingerprint("private-provider/模型" + i),
  );
  const text = encodePreferences({
    ...defaultPreferences,
    general: {
      ...defaultPreferences.general,
      favoriteModels: ["private-provider/模型", ids[0], ...ids],
      hiddenModels: ["bad", ids[1]],
    },
  });
  assert.doesNotMatch(text, /private-provider|模型/);
  const prefs = decodePreferencesJson(text).general;
  assert.deepEqual(prefs.favoriteModels, ids.slice(0, 12));
  assert.deepEqual(prefs.hiddenModels, [
    displayFingerprint("private-provider/模型1"),
  ]);
});

test("legacy inventory hides the same item after restart without persisting names or paths", () => {
  const old = {
    agent: "Codex",
    source: ".codex/skills",
    type: "skill",
    name: "my-skill",
  } as const;
  const key = inventoryKey(old);
  let json = "";
  assert(
    writeDesktopPreferences(
      {
        ...defaultPreferences,
        general: {
          ...defaultPreferences.general,
          disabledExtensions: [key, old.source, key, old.name],
        },
      },
      {
        getItem: () => null,
        setItem: (_, value) => {
          json = value;
        },
      },
    ),
  );
  const restored = readDesktopPreferences({
    getItem: () => json,
    setItem: () => {},
  }).preferences.general;
  assert.deepEqual(restored.disabledExtensions, [
    inventoryKey({ ...old, key: discoveryKey(old) }),
  ]);
  assert(!json.includes(old.source) && !json.includes(old.name));
  assert(
    !restored.disabledExtensions.includes(
      inventoryKey({ ...old, source: ".agents/skills" }),
    ),
  );
});

test("device discovery preferences round trip only extension categories", () => {
  const json = encodePreferences({
    ...defaultPreferences,
    general: {
      ...defaultPreferences.general,
      disabledDiscovery: ["hook", "skill"],
    },
  });
  assert.deepEqual(decodePreferencesJson(json).general.disabledDiscovery, [
    "hook",
    "skill",
  ]);
  for (const disabledDiscovery of [
    undefined,
    ["skill", "skill"],
    [".agents/skills"],
    "hook",
    false,
  ]) {
    const value = decodePreferencesJson(
      JSON.stringify({ schemaVersion: 1, general: { disabledDiscovery } }),
    );
    assert.deepEqual(value.general.disabledDiscovery, []);
  }
});
