import { Dropdown } from "../../components/ui/Dropdown.js";
import { AgentMark } from "../../components/AgentMark.js";
import { remoteRef, type ProviderSettings } from "@corax/protocol";
import type { ProviderProps } from "./ProviderPanel.js";
import { apiModelLabel, apiModels, providerLabel } from "./model-label.js";
import { markForModelRef } from "./agent-identity.js";

export function modelName(settings: ProviderSettings, ref: string) {
  if (ref === "api:deepseek") return "DeepSeek API · deepseek-v4-pro";
  if (!ref.startsWith("remote:")) return `Codex · ${ref}`;
  const provider = settings.providers.find((p) =>
    ref.startsWith(remoteRef(p.id, "")),
  );
  return apiModelLabel(
    provider ? providerLabel(provider, settings) : "—",
    ref.slice(44),
  );
}
export function RolePicker({
  t,
  providers,
  models,
  apiEnabled,
  role,
  change,
}: ProviderProps & { role: "plan" | "exec"; change: (value: string) => void }) {
  const plan = role === "plan";
  const value = providers?.[role] ?? "";
  const builtin = !plan && value === "api:deepseek";
  const unavailable =
    value &&
    !(builtin
      ? apiEnabled
      : models?.some((m) => m.id === value) ||
        providers?.providers.some((p) =>
          p.models.some((m) => remoteRef(p.id, m) === value),
        ));
  return (
    <div id={plan ? "planner" : "executor"} className="provider-role">
      <div>
        <label htmlFor={`model-${role}`}>
          {t(plan ? "rolePlan" : "roleExec")}
        </label>
        <p>{t(plan ? "rolePlanHint" : "roleExecHint")}</p>
        {unavailable && <p role="alert">{t("executorMissing")}</p>}
      </div>
      <div className="role-selection">
        <Dropdown
          id={`model-${role}`}
          label={t(plan ? "plannerLabel" : "executorTitle")}
          value={value}
          onChange={change}
          options={[
            { value: "", label: t(plan ? "plannerAuto" : "executorAuto") },
            ...(unavailable && providers
              ? [
                  {
                    value,
                    icon: (
                      <AgentMark kind={markForModelRef(value, providers)} />
                    ),
                    label:
                      modelName(providers, value) +
                      " · " +
                      t("executorMissing"),
                    disabled: true,
                  },
                ]
              : []),
            ...(models?.map((m) => ({
              value: m.id,
              icon: <AgentMark kind={markForModelRef(m.id, providers)} />,
              label: `Codex · ${m.id}`,
            })) ?? []),
            ...apiModels(providers).map(({ value, name }) => ({
              value,
              icon: <AgentMark kind={markForModelRef(value, providers)} />,
              label: name,
            })),
            ...(!plan && !(builtin && unavailable)
              ? [
                  {
                    value: "api:deepseek",
                    disabled: !apiEnabled,
                    icon: <AgentMark kind="deepseek" />,
                    label: `DeepSeek API · deepseek-v4-pro ${apiEnabled ? "" : t("apiDisabled")}`,
                  },
                ]
              : []),
          ]}
        />
      </div>
    </div>
  );
}
