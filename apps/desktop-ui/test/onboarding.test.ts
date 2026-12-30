import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import {
  remoteRef,
  selectableModel,
  type ProviderSettings,
} from "@corax/protocol";
import { initialStage } from "../src/features/onboarding/state.js";
import { choices, defaultLabel } from "../src/features/onboarding/models.js";
import { newConversationModel } from "../src/features/workbench/model-selection.js";
import { draftRecipient } from "../src/features/workbench/use-default-recipient.js";
import { composerBinding } from "../src/features/workbench/composer-models.js";
const empty: ProviderSettings = {
  providers: [],
  pending: false,
  plan: "",
  exec: "",
};
const local = {
  id: "codex" as const,
  name: "Codex",
  executable: "/bin/codex",
  version: "0.177.4",
  models: ["gpt-test"],
};
test("onboarding respects existing connections, explicit deferral, deletion and interrupted setup", () => {
  assert.equal(initialStage(undefined, empty), "welcome");
  for (const saved of ["skipped", "completed", "deferred"] as const)
    assert.equal(initialStage(saved, empty), "workbench");
  for (const existing of [
    { ...empty, local },
    { ...empty, localProviders: [local] },
  ]) {
    assert.equal(initialStage(undefined, existing), "workbench");
    assert.equal(initialStage("local", existing), "model");
    assert.equal(initialStage("model", existing), "model");
  }
  assert.equal(initialStage("api", empty), "api");
  assert.equal(initialStage("model", empty), "welcome");
});
test("same-name API models preserve identity; Claude configuration alone does not enable native dispatch", () => {
  const claude = { ...local, id: "claude-code" as const, name: "Claude Code" };
  const settings = {
    ...empty,
    localProviders: [claude],
    providers: [randomUUID(), randomUUID()].map((id) => ({
      id,
      name: "shared",
      baseUrl: "https://example.com",
      models: ["gpt-test"],
    })),
  };
  const options = choices(settings);
  assert.equal(options.length, 2);
  assert.notEqual(options[0]?.source, options[1]?.source);
  const main = remoteRef(settings.providers[1]!.id, "gpt-test");
  assert.equal(options[1]?.id, main);
  assert.ok(defaultLabel({ ...settings, main })?.includes(options[1]!.source));
});
test("native defaults apply to a new draft only and never substitute another model when unavailable", () => {
  const settings = { ...empty, local, main: "codex", nativeModel: "gpt-test" };
  const models = [
    {
      id: "gpt-test",
      name: "GPT",
      efforts: ["low" as const],
      defaultEffort: "low" as const,
      isDefault: false,
    },
  ];
  assert.deepEqual(newConversationModel(settings, models), {
    id: "gpt-test",
    effort: "low",
  });
  assert.equal(newConversationModel(settings, models, "old"), undefined);
  const stale = newConversationModel(settings, []);
  assert.ok(stale);
  assert.equal(selectableModel([], stale), false);
});

test("a typed draft holds its original model while a restored draft still needs an explicit recipient", () => {
  const providers = { ...empty, main: "codex", nativeModel: "gpt-test" };
  const initial = {
    draft: "",
    creating: false,
    providerBusy: false,
    providers,
    nativeModel: false,
  };
  const prior = draftRecipient(initial);
  const remote = remoteRef(randomUUID(), "other");
  const editing = {
    ...initial,
    draft: "do the work",
    providers: { ...empty, main: remote },
  };
  assert.deepEqual(draftRecipient(editing, prior), {
    main: "codex",
    nativeModel: "gpt-test",
  });
  assert.equal(draftRecipient({ ...editing, draft: "" }, prior).main, remote);
  assert.equal(draftRecipient({ ...initial, draft: "restored" }).main, "");
  assert.deepEqual(draftRecipient({ ...initial, choice: remote }, prior), {
    main: remote,
  });
  assert.deepEqual(draftRecipient({ ...initial, nativeModel: true }, prior), {
    main: "codex",
  });
});
test("changing effort on the default model can be reset without losing a typed draft", () => {
  const input = {
    models: [
      {
        id: "gpt-test",
        name: "GPT",
        efforts: ["low" as const, "high" as const],
        defaultEffort: "low" as const,
        isDefault: false,
      },
    ],
    providers: { ...empty, main: "codex", nativeModel: "gpt-test" },
    conversation: {},
    main: "codex",
    text: "keep",
  };
  const choice = newConversationModel(input.providers, input.models);
  assert.equal(composerBinding({ ...input, choice }).picker.canFollow, false);
  const changed = composerBinding({
    ...input,
    choice: { id: "gpt-test", effort: "high" },
  });
  assert.equal(changed.picker.canFollow, true);
  assert.deepEqual(changed.change(), { target: "codex", native: choice });
});
