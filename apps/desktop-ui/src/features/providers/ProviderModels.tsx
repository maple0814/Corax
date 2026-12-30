import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useState } from "react";
import {
  validWindow,
  classifyModelAgent,
  type ModelAgentId,
  type ModelReasoningCapability,
  type ProviderInfo,
  type ReasoningLevel,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { Icon } from "../../components/Icon.js";
import { AgentMark } from "../../components/AgentMark.js";
import type { AgentMarkKind } from "./agent-identity.js";
import { modelBrandForId } from "./model-brand.js";
import { displayKey } from "./model-label.js";
import { CheckboxControl } from "../../components/ui/CheckboxControl.js";

const reasoningLevels: readonly ReasoningLevel[] = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
];
const noReasoningDefault = "provider-default" as const;

export function ProviderMark({
  kind,
  size,
}: {
  kind: AgentMarkKind;
  size: number;
}) {
  return (
    <span className="provider-mark">
      <AgentMark kind={kind} size={size} />
    </span>
  );
}

export function ModelCount({ t, count }: Localized & { count: number }) {
  return (
    <span className="provider-count">
      {t(count === 1 ? "providerModelOne" : "providerModelCount").replace(
        "{count}",
        String(count),
      )}
    </span>
  );
}

export function agentOptions(t: Localized["t"]) {
  return [
    { value: "codex", label: t("providerAgentCodex") },
    { value: "claude-code", label: t("providerAgentClaude") },
    { value: "deepseek", label: t("providerAgentDeepSeek") },
    { value: "kimi", label: t("providerAgentKimi") },
    { value: "glm", label: t("providerAgentGlm") },
    { value: "gemini", label: t("providerAgentGemini") },
    { value: "grok", label: t("providerAgentGrok") },
    { value: "qwen", label: t("providerAgentQwen") },
    { value: "unknown", label: t("providerAgentUnknown") },
  ] as const;
}
const pageSize = 40;
export function ProviderModels({
  t,
  models,
  modelAgents,
  disabled,
  onAssign,
  meters,
  onWindow,
  reasoningEfforts,
  onReasoningEfforts,
}: Localized &
  Pick<
    ProviderInfo,
    "models" | "modelAgents" | "meters" | "reasoningEfforts"
  > & {
    onWindow?: (model: string, window: number | null) => Promise<boolean>;
    disabled?: boolean;
    onAssign?: (model: string, agent: ModelAgentId) => void;
    onReasoningEfforts?: (
      model: string,
      capability: ModelReasoningCapability | null,
    ) => Promise<boolean>;
  }) {
  const [editing, edit] = useState<string>();
  const [editingReasoning, editReasoning] = useState<string>();
  const [value, setValue] = useState("");
  const [query, search] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const term = displayKey(query);
  const shown = term
    ? models.filter((id) => displayKey(id).includes(term))
    : models;
  const options = agentOptions(t);
  return (
    <div className="provider-models">
      {(models.length > 5 || query) && (
        <label className="provider-search">
          <Icon name="search" size={15} />
          <Input
            type="search"
            aria-label={t("searchModels")}
            placeholder={t("searchModels")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              setLimit(pageSize);
            }}
          />
        </label>
      )}
      {!shown.length ? (
        <div role="status">{t("noModelsMatch")}</div>
      ) : (
        <ul key={term} className="provider-model-list">
          {shown.slice(0, limit).map((model) => {
            const match = modelAgents?.[model] ?? classifyModelAgent(model);
            const meter = meters?.[model];
            const limit = meter?.catalogWindow ?? meter?.manualWindow;
            return (
              <li key={model} className="provider-model-row">
                <ProviderMark kind={modelBrandForId(model)} size={16} />
                <code title={model}>{model}</code>
                {onWindow && (
                  <Button
                    type="button"
                    disabled={disabled}
                    className="provider-limit"
                    aria-expanded={editing === model}
                    aria-label={`${t("meterWindow")} · ${model}`}
                    onClick={() => {
                      edit(editing === model ? undefined : model);
                      setValue(String(meter?.manualWindow ?? ""));
                    }}
                  >
                    {limit ?? t("meterSet")}
                  </Button>
                )}
                {onAssign && (
                  <Dropdown<ModelAgentId>
                    label={t("providerModelAgent") + ": " + model}
                    value={match.agentId}
                    options={options}
                    disabled={disabled}
                    onChange={(agent) => onAssign(model, agent)}
                  />
                )}
                {onReasoningEfforts && (
                  <Button
                    type="button"
                    className="provider-reasoning-trigger"
                    aria-expanded={editingReasoning === model}
                    aria-label={`${t("providerReasoning")}: ${model}`}
                    disabled={disabled}
                    onClick={() =>
                      editReasoning(
                        editingReasoning === model ? undefined : model,
                      )
                    }
                  >
                    {t("providerReasoning")}
                    {reasoningEfforts?.[model] && " ·"}
                  </Button>
                )}
                {onWindow && editing === model && (
                  <div className="provider-window">
                    <label>
                      {t("meterWindow")}{" "}
                      <Input
                        inputMode="numeric"
                        value={value}
                        disabled={disabled}
                        placeholder={String(meter?.catalogWindow ?? "—")}
                        maxLength={10}
                        onChange={(e) => setValue(e.target.value)}
                      />
                    </label>
                    <Button
                      type="button"
                      disabled={
                        disabled ||
                        !/^\d+$/.test(value) ||
                        !validWindow(Number(value))
                      }
                      onClick={async () => {
                        if (await onWindow(model, Number(value)))
                          edit(undefined);
                      }}
                    >
                      {t("meterSave")}
                    </Button>
                    {meter?.manualWindow && (
                      <Button
                        type="button"
                        disabled={disabled}
                        onClick={async () => {
                          if (await onWindow(model, null)) edit(undefined);
                        }}
                      >
                        {t("meterClear")}
                      </Button>
                    )}
                    <small>{t("meterWindowHint")}</small>
                  </div>
                )}
                {onReasoningEfforts && editingReasoning === model && (
                  <ReasoningEditor
                    t={t}
                    disabled={disabled}
                    model={model}
                    capability={reasoningEfforts?.[model]}
                    save={(next) => onReasoningEfforts(model, next)}
                  />
                )}
              </li>
            );
          })}
          {shown.length > limit && (
            <li>
              <Button
                type="button"
                className="provider-more"
                onClick={() => setLimit((n) => n + pageSize)}
              >
                {t("providerMoreModels")}
              </Button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function ReasoningEditor({
  t,
  disabled,
  model,
  capability,
  save,
}: Localized & {
  disabled?: boolean;
  model: string;
  capability?: ModelReasoningCapability;
  save: (next: ModelReasoningCapability | null) => Promise<boolean>;
}) {
  const efforts = capability?.efforts ?? [];
  async function toggle(level: ReasoningLevel, checked: boolean) {
    const nextEfforts = reasoningLevels.filter((item) =>
      item === level ? checked : efforts.includes(item),
    );
    if (!nextEfforts.length) {
      await save(null);
      return;
    }
    const nextDefault = capability
      ? capability.defaultEffort &&
        nextEfforts.includes(capability.defaultEffort)
        ? capability.defaultEffort
        : undefined
      : nextEfforts[0];
    await save({
      efforts: nextEfforts,
      ...(nextDefault ? { defaultEffort: nextDefault } : {}),
    });
  }
  return (
    <div
      className="provider-reasoning-editor"
      aria-label={`${t("providerReasoning")}: ${model}`}
    >
      <div className="provider-reasoning-levels">
        {reasoningLevels.map((level) => (
          <label key={level}>
            <CheckboxControl
              checked={efforts.includes(level)}
              disabled={disabled}
              onCheckedChange={(checked) =>
                void toggle(level, checked === true)
              }
            />
            <span>{level}</span>
          </label>
        ))}
      </div>
      {efforts.length > 0 && (
        <Dropdown<ReasoningLevel | typeof noReasoningDefault>
          label={t("providerReasoningDefault")}
          value={capability?.defaultEffort ?? noReasoningDefault}
          disabled={disabled}
          options={[
            {
              value: noReasoningDefault,
              label: t("providerReasoningNoDefault"),
            },
            ...efforts.map((level) => ({ value: level, label: level })),
          ]}
          onChange={(defaultEffort) =>
            void save({
              efforts,
              ...(defaultEffort === noReasoningDefault
                ? {}
                : { defaultEffort }),
            })
          }
        />
      )}
      <small>{t("providerReasoningHint")}</small>
    </div>
  );
}
