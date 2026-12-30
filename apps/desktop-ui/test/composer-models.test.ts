import assert from "node:assert/strict";
import test from "node:test";
import {
  remoteRef,
  type ModelOption,
  type ModelSelection,
  type ProviderSettings,
} from "@corax/protocol";
import {
  composerBinding,
  composerModels,
  composerModelSources,
  composerSelection,
  nativeRecipient,
} from "../src/features/workbench/composer-models.js";
import {
  pickerSelection,
  remoteModelSelection,
} from "../src/features/workbench/model-selection.js";

test("a removed conversation connection cannot be replaced by the same model on a different default connection", () => {
  const a = "11111111-1111-1111-1111-111111111111";
  const b = "22222222-2222-2222-2222-222222222222";
  const original = remoteRef(a, "same");
  const replacement = remoteRef(b, "same");
  const input = {
    conversation: { sessionId: "existing", main: original },
    providers: {
      main: replacement,
      pending: false,
      plan: "",
      exec: "",
      providers: [
        {
          id: b,
          name: "other",
          baseUrl: "https://fixture.invalid",
          models: ["same"],
        },
      ],
    },
    main: "codex",
    choice: { id: "native" },
    models: [],
    text: "draft",
  };
  for (const providers of [undefined, input.providers]) {
    const current = composerBinding({ ...input, providers });
    assert.equal(current.picker.canFollow, false);
    assert.equal(current.picker.followLabel, "followThreadModel");
    assert.equal(current.change(), undefined);
    assert.equal(current.change({ id: replacement })?.target, replacement);
  }
  const scratch = composerBinding({ ...input, conversation: {} });
  assert.equal(scratch.picker.followLabel, "useProjectDefaultModel");
  assert.equal(scratch.change()?.target, replacement);
  assert.equal(
    composerBinding({
      ...input,
      conversation: {},
      providers: undefined,
    }).change(),
    undefined,
  );
});

test("a restored unbound draft cannot advertise a stale native recipient or effort", () => {
  const input = {
    conversation: {},
    models: [],
    text: "local draft",
    main: "",
    choice: { id: "old", effort: "high" },
    threadModel: { id: "older" },
  } as const;
  const { picker, unavailable } = composerBinding(input);
  assert.equal(picker.unassigned, true);
  assert.equal(picker.displayed, undefined);
  assert.equal(picker.canFollow, false);
  assert.equal(unavailable, false);
  const legacy = composerBinding({ ...input, main: undefined });
  assert.equal(legacy.picker.unassigned, false);
  assert.equal(legacy.unavailable, true);
  assert.equal(legacy.picker.displayed, input.choice);
});

test("one composer catalog keeps native and same-named API models bound to their connection", () => {
  const a = "11111111-1111-1111-1111-111111111111";
  const b = "22222222-2222-2222-2222-222222222222";
  const models = composerModels(
    [
      {
        id: "same",
        name: "same",
        efforts: ["low", "high"],
        defaultEffort: "high",
        isDefault: true,
      },
    ],
    {
      pending: false,
      plan: "",
      exec: "",
      providers: [a, b].map((id, i) => ({
        id,
        name: i ? "Other" : "Codex",
        baseUrl: "https://fixture.invalid",
        models: ["same"],
      })),
    },
  );
  assert.deepEqual(
    models.map((m) => m.id),
    ["same", remoteRef(a, "same"), remoteRef(b, "same")],
  );
  assert.equal(new Set(models.map((m) => m.name)).size, 3);
  assert.equal(models[1].name, "API · Codex · same");
  assert.deepEqual(models[0].efforts, ["low", "high"]);
  assert(models.slice(1).every((m) => m.efforts.length === 0));
});

test("API model effort options follow explicit per-connection model capabilities", () => {
  const providerId = "11111111-1111-4111-8111-111111111111";
  const models = composerModels([], {
    pending: false,
    plan: "",
    exec: "",
    providers: [
      {
        id: providerId,
        name: "Team API",
        baseUrl: "https://fixture.invalid",
        models: ["reasoning-model", "plain-model"],
        reasoningEfforts: {
          "reasoning-model": {
            efforts: ["low", "medium", "high"],
            defaultEffort: "medium",
          },
        },
      },
    ],
  });
  const reasoning = models.find((model) =>
    model.id.endsWith("reasoning-model"),
  );
  const plain = models.find((model) => model.id.endsWith("plain-model"));
  assert.deepEqual(reasoning?.efforts, ["low", "medium", "high"]);
  assert.equal(reasoning?.defaultEffort, "medium");
  assert.deepEqual(plain?.efforts, []);
});

test("remote model switches bind the selected effort to that exact API model", () => {
  const providerId = "11111111-1111-4111-8111-111111111111";
  const first = remoteRef(providerId, "first");
  const second = remoteRef(providerId, "second");
  const initialChoice: ModelSelection = { id: first, effort: "low" };
  const providers: ProviderSettings = {
    pending: false,
    plan: "",
    exec: "",
    providers: [
      {
        id: providerId,
        name: "Team API",
        baseUrl: "https://fixture.invalid",
        models: ["first", "second"],
        reasoningEfforts: {
          first: { efforts: ["low", "high"], defaultEffort: "high" as const },
          second: { efforts: ["medium"], defaultEffort: "medium" as const },
        },
      },
    ],
  };
  const current = composerBinding({
    conversation: {},
    providers,
    models: composerModels([], providers),
    main: first,
    choice: initialChoice,
    text: "draft",
  });
  assert.deepEqual(current.picker.displayed, { id: first, effort: "low" });
  const secondModel = composerModels([], providers).find(
    (model) => model.id === second,
  );
  assert(secondModel);
  assert.deepEqual(pickerSelection(secondModel, initialChoice), {
    id: second,
    effort: "medium",
  });
  assert.deepEqual(current.change({ id: second, effort: "medium" as const }), {
    target: second,
    native: { id: second, effort: "medium" },
  });
  const withoutDefault: ModelOption = {
    id: remoteRef(providerId, "without-default"),
    name: "Without default",
    efforts: ["low", "high"],
    isDefault: false,
  };
  assert.deepEqual(pickerSelection(withoutDefault), {
    id: withoutDefault.id,
  });
});

test("the selected remote default model displays and sends its configured default effort", () => {
  const providerId = "11111111-1111-4111-8111-111111111111";
  const id = remoteRef(providerId, "reasoning-model");
  const providers: ProviderSettings = {
    pending: false,
    plan: "",
    exec: "",
    providers: [
      {
        id: providerId,
        name: "Team API",
        baseUrl: "https://fixture.invalid",
        models: ["reasoning-model", "plain-model"],
        reasoningEfforts: {
          "reasoning-model": {
            efforts: ["low", "high"],
            defaultEffort: "high",
          },
        },
      },
    ],
  };
  const models = composerModels([], providers);
  const binding = composerBinding({
    conversation: {},
    providers,
    models,
    main: id,
    text: "first request",
  });

  assert.deepEqual(binding.picker.displayed, { id, effort: "high" });
  assert.deepEqual(remoteModelSelection(models, id), { id, effort: "high" });
  assert.deepEqual(remoteModelSelection(models, id, { id, effort: "low" }), {
    id,
    effort: "low",
  });
  assert.deepEqual(remoteModelSelection(models, id, { id, effort: "medium" }), {
    id,
    effort: "high",
  });

  const plain = models.find((model) => model.id.endsWith("plain-model"));
  assert(plain);
  assert.deepEqual(remoteModelSelection(models, plain.id), { id: plain.id });
});

test("provider navigation keeps generic API connections independently filterable", () => {
  const ids = [
    "11111111-1111-1111-1111-111111111111",
    "22222222-2222-2222-2222-222222222222",
  ];
  const providers = {
    pending: false,
    plan: "",
    exec: "",
    providers: ids.map((id, index) => ({
      id,
      name: index === 0 ? "DeepSeek" : "Team API",
      baseUrl: "https://fixture.invalid",
      models: ["same", index === 0 ? "deepseek-v4" : "team-model"],
    })),
  };
  const models = composerModels(
    [
      {
        id: "native",
        name: "Codex model",
        efforts: ["low", "high"],
        defaultEffort: "high",
        isDefault: true,
      },
    ],
    providers,
  );
  const sources = composerModelSources(models, providers, {
    codex: "Codex",
    other: "Other models",
  });
  assert.deepEqual(
    sources.map(({ id, label, mark }) => ({ id, label, mark })),
    [
      { id: "codex", label: "Codex", mark: "codex" },
      { id: `provider:${ids[0]}`, label: "DeepSeek", mark: "deepseek" },
      { id: `provider:${ids[1]}`, label: "Team API", mark: "api" },
    ],
  );
  assert.deepEqual(sources[1].modelIds, [
    remoteRef(ids[0], "same"),
    remoteRef(ids[0], "deepseek-v4"),
  ]);
  assert.deepEqual(sources[2].modelIds, [
    remoteRef(ids[1], "same"),
    remoteRef(ids[1], "team-model"),
  ]);
});

test("classified models from one provider are grouped by Agent", () => {
  const id = "11111111-1111-1111-1111-111111111111";
  const providers = {
    pending: false,
    plan: "",
    exec: "",
    providers: [
      {
        id,
        name: "Provider A",
        baseUrl: "https://fixture.invalid",
        models: ["gpt-6.2-sol", "claude-4.5-sonnet", "team-model"],
        modelAgents: {
          "gpt-6.2-sol": {
            agentId: "codex" as const,
            source: "user" as const,
            status: "confirmed" as const,
          },
          "claude-4.5-sonnet": {
            agentId: "claude-code" as const,
            source: "user" as const,
            status: "confirmed" as const,
          },
          "team-model": {
            agentId: "unknown" as const,
            source: "system-rule" as const,
            status: "unknown" as const,
          },
        },
      },
    ],
  };
  const models = composerModels([], providers);
  const sources = composerModelSources(models, providers, {
    codex: "Codex",
    claude: "Claude Code",
    other: "Other models",
  });
  assert.deepEqual(
    sources.map((source) => source.id),
    ["agent:codex", "agent:claude-code", "agent:unknown"],
  );
  assert.deepEqual(sources[0]?.modelIds, [remoteRef(id, "gpt-6.2-sol")]);
  assert.deepEqual(sources[1]?.modelIds, [remoteRef(id, "claude-4.5-sonnet")]);
  assert.deepEqual(sources[2]?.modelIds, [remoteRef(id, "team-model")]);
});

test("distinct native ids with one public display name remain identifiable in the picker", () => {
  const names = composerModels(
    ["model-a", "model-b"].map((id) => ({
      id,
      name: "Shared",
      isDefault: false,
      efforts: [],
    })),
  );
  assert(
    names.every((m) => m.name.includes(m.id) && m.name.includes("Shared")),
  );
});

test("a withdrawn model or effort cannot be reselected through another model with the same label", () => {
  const models: ModelOption[] = ["first", "second"].map((id) => ({
    id,
    name: "Twin",
    efforts: ["low", "high"],
    defaultEffort: "high",
    isDefault: id === "first",
  }));
  const selected = { id: "second", effort: "low" } as const;
  assert.equal(nativeRecipient(models, selected), "Codex [second] · Twin");
  assert.equal(nativeRecipient([models[0]], selected), undefined);
  assert.equal(
    nativeRecipient([models[0], { ...models[1], efforts: ["high"] }], selected),
    undefined,
  );
  assert.equal(nativeRecipient(models, { id: "second" }), undefined);
  assert.equal(nativeRecipient(models), "Codex");
});

test("lookalike connections sharing a UUID prefix keep distinct labels across catalogue reordering", () => {
  const providers = ["Team A", "Team  A", "Ｔeam A"].map((name, i) => ({
    id: `aaabcd0${i}-1111-1111-1111-111111111111`,
    name,
    baseUrl: "https://fixture.invalid",
    models: ["same"],
  }));
  const catalogue = (rows: typeof providers) =>
    composerModels([], {
      providers: rows,
      pending: false,
      plan: "",
      exec: "",
    });
  const models = catalogue(providers);
  assert.equal(
    new Set(models.map((m) => m.name.normalize("NFKC").replace(/\s+/g, " ")))
      .size,
    3,
  );
  assert.deepEqual(models, catalogue([...providers].reverse()).reverse());
  const literal = {
    ...providers[0],
    id: "bbbbbbbb-1111-1111-1111-111111111111",
    name: "[aaabcd00] Team A",
  };
  const expanded = catalogue([...providers, literal]);
  assert.notEqual(expanded[0].name, expanded[3].name);
  for (const [i, p] of providers.entries()) {
    assert.equal(models[i].id, remoteRef(p.id, "same"));
    assert(models[i].name.includes(p.name));
  }
  assert.equal(catalogue([providers[0]])[0].name, "API · Team A · same");
  const native = composerModels(
    ["Team A", "Team  A"].map((name, i) => ({
      id: `native-${i}`,
      name,
      efforts: [],
      isDefault: false,
    })),
  );
  assert(native.every((m) => m.name.includes(m.id)));
});

test("local follow never substitutes a default effort or bypasses an empty catalogue", () => {
  const models: ModelOption[] = [
    {
      id: "a",
      name: "A",
      efforts: ["low"],
      defaultEffort: "low",
      isDefault: true,
    },
  ];
  const choice = { id: "a", effort: "low" } as const;
  const input = {
    main: "codex",
    continuation: "local",
    text: "/plan check",
    models,
  } as const;
  for (const threadModel of [
    { id: "a" },
    { id: "a", effort: "high" },
    { id: "missing" },
  ] as const) {
    const failed = composerSelection({ ...input, threadModel });
    assert.equal(failed.unavailable, true);
    assert.deepEqual(failed.selection, threadModel);
    const chosen = composerSelection({ ...input, threadModel, choice });
    assert.equal(chosen.canFollow, false);
    assert.equal(chosen.unavailable, false);
    assert.equal(chosen.selection, choice);
    assert.equal(
      composerSelection({ ...input, threadModel: choice, choice: threadModel })
        .canFollow,
      true,
    );
  }
  assert(
    composerSelection({ ...input, models: [], threadModel: choice })
      .unavailable,
  );
});

test("legacy threads, API requests and standalone compact do not inherit a local model parameter", () => {
  const input = {
    models: [],
    main: "codex",
    continuation: "local",
    text: "follow up",
    threadModel: { id: "gone" },
  } as const;
  const main = remoteRef("11111111-1111-1111-1111-111111111111", "gone");
  for (const result of [
    composerSelection({ ...input, main, choice: input.threadModel }),
    composerSelection({ ...input, continuation: "live" }),
    composerSelection({ ...input, text: " /compact\n" }),
  ]) {
    assert.equal(result.selection, undefined);
    assert.equal(result.unavailable, false);
  }
  const compact = composerSelection({
    ...input,
    text: "/compact",
    choice: input.threadModel,
  });
  assert(compact.canFollow && compact.unavailable);
  assert.equal(compact.selection, input.threadModel);
});
