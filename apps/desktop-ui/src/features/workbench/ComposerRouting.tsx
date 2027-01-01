import { CheckboxControl } from "../../components/ui/CheckboxControl.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { apiModels } from "../providers/model-label.js";
import { useState } from "react";
import {
  projectChatOnly,
  executionChoice,
  type AgentPolicy,
  type orchestrationInput,
  type ProviderSettings,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { modelName } from "../providers/RolePicker.js";

export function ComposerRouting({
  t,
  draft,
  input: { target, intent },
  policy,
  mainLabel,
  providers,
  candidate,
  onExecutorChange,
}: Localized & {
  draft: string;
  input: ReturnType<typeof orchestrationInput>;
  policy?: AgentPolicy;
  mainLabel: string;
  providers: ProviderSettings;
  candidate?: string;
  onExecutorChange?: () => void;
}) {
  const [selected, setSelected] = useState(false);
  const [second, setSecond] = useState("");
  const catalog = apiModels(providers).filter(
    ({ value }) => !projectChatOnly(value),
  );
  const unavailable =
    candidate?.startsWith("remote:") &&
    !catalog.some((o) => o.value === candidate);
  const options =
    selected && candidate?.startsWith("remote:")
      ? catalog.filter((o) => o.value !== candidate)
      : [];
  const choice = executionChoice(draft, selected ? candidate : undefined);
  const hint =
    choice === "invalid"
      ? t(target === "executor" ? "chooseExecutor" : "invalidAddress")
      : choice === "independent"
        ? t(target === "codex" ? "delegateCodex" : "delegateIndependent")
        : policy
          ? t("participationDraft").replace(
              "{role}",
              t(`policy_${policy.participation}`),
            )
          : t("policyPending");
  return (
    <div
      className="composer-routing"
      data-testid="composer-routing"
      data-routing-state="active"
    >
      <span>
        {t("mainAgent")} · {mainLabel}
      </span>
      <span>
        {intent === "suggest" && `${t("suggestDraft")} · `}
        {intent === "auto" && `${t("autoDraft")} · `}
        <span role="status" data-testid="composer-routing-status">
          {hint}
        </span>
        {candidate && (
          <label>
            <CheckboxControl
              name="executor"
              required={target === "executor"}
              value={candidate}
              checked={selected}
              onCheckedChange={(next) => {
                onExecutorChange?.();
                setSecond("");
                setSelected(next);
              }}
            />
            {t("useExecutor")} · {modelName(providers, candidate)}
          </label>
        )}
        {(unavailable ||
          (second && !options.some((o) => o.value === second))) && (
          <span role="alert" data-testid="composer-routing-alert">
            {t("executorMissing")}
          </span>
        )}
        {selected && (options.length > 0 || second) && (
          <Dropdown
            label={t("secondExecutor")}
            name="secondExecutor"
            value={second}
            onChange={(value) => {
              onExecutorChange?.();
              setSecond(value);
            }}
            options={[
              { value: "", label: t("singleExecutor") },
              ...(second && !options.some((o) => o.value === second)
                ? [
                    {
                      value: second,
                      label: t("executorMissing"),
                      disabled: true,
                    },
                  ]
                : []),
              ...options.map((o) => ({ value: o.value, label: o.name })),
            ]}
          />
        )}
      </span>
    </div>
  );
}
