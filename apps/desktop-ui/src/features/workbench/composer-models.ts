import {
  isRemoteRef,
  remoteRef,
  hasTarget,
  remoteAgent,
  selectableModel,
  type Continuation,
  type ModelOption,
  type ModelAgentId,
  type ModelSelection,
  type ProviderSettings,
} from "@corax/protocol";
import {
  apiModels,
  displayKey,
  providerLabel,
} from "../providers/model-label.js";
import {
  agentForModelRef,
  markForModelRef,
  type AgentMarkKind,
} from "../providers/agent-identity.js";
import {
  newConversationModel,
  remoteModelSelection,
} from "./model-selection.js";

export type ComposerModelSource = {
  id: string;
  label: string;
  mark: AgentMarkKind;
  modelIds: readonly string[];
};

export function composerModelSources(
  models: readonly ModelOption[],
  providers: ProviderSettings | undefined,
  labels: { codex: string; other: string; claude?: string },
): ComposerModelSource[] {
  const sources: ComposerModelSource[] = [];
  const assigned = new Set<string>();
  const add = (
    id: string,
    label: string,
    mark: AgentMarkKind,
    entries: readonly ModelOption[],
  ) => {
    const modelIds = entries
      .map((model) => model.id)
      .filter((modelId) => !assigned.has(modelId));
    if (!modelIds.length) return;
    modelIds.forEach((modelId) => assigned.add(modelId));
    sources.push({ id, label, mark, modelIds });
  };

  const hasClassification = !!providers?.providers.some(
    (provider) =>
      provider.routing ||
      (provider.modelAgents && Object.keys(provider.modelAgents).length),
  );
  if (hasClassification) {
    const groups: readonly [string, string, AgentMarkKind, ModelAgentId][] = [
      ["codex", labels.codex, "codex", "codex"],
      ["claude-code", labels.claude ?? "Claude Code", "claude", "claude-code"],
      ["deepseek", "DeepSeek", "deepseek", "deepseek"],
      ["kimi", "Kimi", "kimi", "kimi"],
      ["glm", "GLM", "glm", "glm"],
      ["gemini", "Google", "gemini", "gemini"],
      ["grok", "Grok", "grok", "grok"],
      ["qwen", "Qwen", "qwen", "qwen"],
      ["unknown", labels.other, "unknown", "unknown"],
    ];
    for (const [id, label, mark, agentId] of groups)
      add(
        `agent:${id}`,
        label,
        mark,
        models.filter(
          (model) => agentForModelRef(model.id, providers) === agentId,
        ),
      );
    return sources;
  }

  add(
    "codex",
    labels.codex,
    "codex",
    models.filter((model) => markForModelRef(model.id, providers) === "codex"),
  );
  if (providers) {
    for (const provider of providers.providers) {
      const refs = new Set(
        provider.models.map((model) => remoteRef(provider.id, model)),
      );
      const entries = models.filter((model) => refs.has(model.id));
      add(
        `provider:${provider.id}`,
        providerLabel(provider, providers),
        entries[0] ? markForModelRef(entries[0].id, providers) : "api",
        entries,
      );
    }
  }
  const other = models.filter((model) => !assigned.has(model.id));
  if (other.length)
    add("other", labels.other, markForModelRef(other[0].id, providers), other);
  return sources;
}

type ComposerSelection = {
  selection?: ModelSelection;
  unavailable: boolean;
  canFollow: boolean;
};

export type HandoffRecipient = { target: string; native?: ModelSelection };

// A stale id or effort must never reselect a same-named model or its default.
export function nativeRecipient(
  models: ModelOption[],
  selection?: ModelSelection,
) {
  if (!selection) return "Codex";
  if (!selectableModel(models, selection)) return;
  return composerModels(models).find((model) => model.id === selection.id)
    ?.name;
}

// Clearing a choice follows the conversation, even if an older Codex
// carrier has a different (or retired) model. Only a new group uses settings.
function followTarget(
  conversation: { sessionId?: string; main?: string },
  providers: ProviderSettings | undefined,
  nativeAvailable: boolean,
) {
  const target = conversation.sessionId
    ? (conversation.main ?? "codex")
    : providers && (providers.main ?? "codex");
  if (target === "codex") return nativeAvailable ? target : undefined;
  return providers?.providers.some((p) => hasTarget(p, target))
    ? target
    : undefined;
}

export function composerBinding({
  conversation,
  providers,
  models,
  main,
  threadModel,
  choice,
  text,
}: {
  conversation: {
    sessionId?: string;
    main?: string;
    continuation?: Continuation;
  };
  providers?: ProviderSettings;
  models: readonly ModelOption[];
  main?: string;
  threadModel?: ModelSelection;
  choice?: ModelSelection;
  text: string;
}) {
  const { unavailable, canFollow } = composerSelection({
    models,
    main,
    continuation: conversation.continuation,
    threadModel,
    choice,
    text,
  });
  const follow = followTarget(conversation, providers, canFollow);
  const unassigned = main === "";
  const remote = main && main !== "codex" ? { id: main } : undefined;
  const remoteDisplayed = remote
    ? remoteModelSelection(models, remote.id, choice)
    : undefined;
  const followLabel = conversation.sessionId
    ? ("followThreadModel" as const)
    : ("useProjectDefaultModel" as const);
  // An anchored Codex draft may have no model id, even after the project
  // default has moved to an API. Compare recipients, not just model ids.
  const target = main ?? "codex";
  const defaultNative = newConversationModel(
    providers,
    models,
    conversation.sessionId,
  );
  const overridden =
    target !== follow ||
    (!remote &&
      (choice?.id !== defaultNative?.id ||
        choice?.effort !== defaultNative?.effort ||
        choice?.serviceTier !== defaultNative?.serviceTier));
  const source = overridden
    ? ("modelNextTurn" as const)
    : conversation.sessionId
      ? ("threadModel" as const)
      : ("useProjectDefaultModel" as const);
  return {
    unavailable: !unassigned && unavailable,
    picker: {
      unassigned,
      followLabel,
      source,
      displayed: unassigned
        ? undefined
        : remote
          ? (remoteDisplayed ?? remote)
          : (choice ?? threadModel),
      canFollow: !unassigned && !!follow && overridden,
    },
    change(next?: ModelSelection) {
      if (!next) {
        if (!follow) return;
        // Keep a nonempty scratch draft on the explicitly restored default.
        return {
          target: !conversation.sessionId && text ? follow : undefined,
          native: text && follow === "codex" ? defaultNative : undefined,
        };
      }
      return isRemoteRef(next.id)
        ? { target: next.id, native: next }
        : { target: "codex", native: next };
    },
  };
}

// Legacy sessions follow the native thread implicitly. A local session must
// also be able to start a fresh carrier with the model shown in the composer.
export function composerSelection({
  models,
  main,
  continuation,
  threadModel,
  choice,
  text,
}: {
  models: readonly ModelOption[];
  main?: string;
  continuation?: Continuation;
  threadModel?: ModelSelection;
  choice?: ModelSelection;
  text: string;
}): ComposerSelection {
  const inherited =
    continuation === "local" && text.trim() !== "/compact"
      ? threadModel
      : undefined;
  const selection =
    main && main !== "codex" ? undefined : (choice ?? inherited);
  return {
    selection,
    unavailable: !!selection && !selectableModel(models, selection),
    canFollow: !inherited || selectableModel(models, inherited),
  };
}

export function composerModels(
  native: ModelOption[],
  providers?: ProviderSettings,
): ModelOption[] {
  const counts = new Map<string, number>();
  for (const { name } of native) {
    const key = displayKey(name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [
    ...native.map((model) => ({
      ...model,
      name:
        counts.get(displayKey(model.name)) === 1
          ? `Codex · ${model.name}`
          : `Codex [${model.id}] · ${model.name}`,
    })),
    ...apiModels(providers).map(({ value, name }) => {
      const provider = providers?.providers.find(
        (item) => item.id === value.slice(7, 43),
      );
      const capability = remoteAgent(value)
        ? undefined
        : provider?.reasoningEfforts?.[value.slice(44)];
      return {
        id: value,
        name,
        efforts: capability?.efforts ?? [],
        ...(capability?.defaultEffort
          ? { defaultEffort: capability.defaultEffort }
          : {}),
        isDefault: false,
      };
    }),
  ];
}
