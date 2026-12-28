import { Dropdown } from "../../components/ui/Dropdown.js";
import { AgentMark } from "../../components/AgentMark.js";
import { remoteRef, type ProviderSettings } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { modelName } from "./RolePicker.js";
import { apiModels } from "./model-label.js";
import { markForModelRef } from "./agent-identity.js";

export function DefaultAgentPicker({
  t,
  providers,
  change,
}: Localized & {
  providers?: ProviderSettings;
  change: (main: string) => void;
}) {
  const target = providers?.main ?? "codex";
  const available =
    target === "codex" ||
    providers?.providers.some((p) =>
      p.models.some((m) => remoteRef(p.id, m) === target),
    );
  return (
    <div className="provider-role">
      <div>
        <label htmlFor="model-main">{t("defaultMain")}</label>
        <p id="model-main-hint">{t("defaultMainHint")}</p>
        {providers && !available && (
          <p role="alert">{t("defaultMainMissing")}</p>
        )}
      </div>
      <div className="role-selection">
        <Dropdown
          id="model-main"
          label={t("defaultMain")}
          descriptionId="model-main-hint"
          value={providers ? target : ""}
          disabled={!providers}
          onChange={change}
          options={[
            ...(!providers
              ? [{ value: "", label: t("providerLoading"), disabled: true }]
              : []),
            {
              value: "codex",
              label: "Codex",
              icon: <AgentMark kind="codex" />,
            },
            ...(providers && !available
              ? [
                  {
                    value: target,
                    icon: (
                      <AgentMark kind={markForModelRef(target, providers)} />
                    ),
                    label:
                      modelName(providers, target) +
                      " · " +
                      t("executorMissing"),
                    disabled: true,
                  },
                ]
              : []),
            ...apiModels(providers).map(({ value, name }) => ({
              value,
              icon: <AgentMark kind={markForModelRef(value, providers)} />,
              label: `${name} · ${t("textOnly")}`,
            })),
          ]}
        />
      </div>
    </div>
  );
}
