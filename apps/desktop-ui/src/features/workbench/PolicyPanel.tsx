import { Dropdown } from "../../components/ui/Dropdown.js";
import { useState } from "react";
import {
  orchestrationModes,
  participationModes,
  reportModes,
  isAgentPolicy,
  isReporterChoice,
  supports,
  type AgentPolicy,
  type AgentProfile,
  type ModelOption,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
export type PolicyApi = {
  policy?: AgentPolicy;
  profile?: AgentProfile;
  models?: ModelOption[];
  savePolicy: (next: AgentPolicy) => Promise<TranslationKey | undefined>;
};
export function PolicyPanel({ t, api }: Localized & { api?: PolicyApi }) {
  const [saving, setSaving] = useState(false),
    [failed, setFailed] = useState<TranslationKey>();
  const value = api?.policy;
  if (!api || !value) return <p role="status">{t("notConnected")}</p>;
  const instanceId = api.profile?.instanceId ?? "";
  const models = supports(api.profile, "reporter")
    ? (api.models ?? []).filter((m) =>
        isReporterChoice({ instanceId, model: m.id }),
      )
    : [];
  const stale =
    value.reporter &&
    (value.reporter.instanceId !== instanceId ||
      !models.some((m) => m.id === value.reporter?.model));
  async function update(change: Partial<AgentPolicy>, resetReporter = false) {
    const next = { ...value, ...change };
    if (resetReporter || change.report === "manual") delete next.reporter;
    if (!api || saving || !isAgentPolicy(next)) return;
    setSaving(true);
    try {
      setFailed(await api.savePolicy(next));
    } catch {
      setFailed("provider_storage");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="settings-section-panel" id="orchestration">
      <h2>{t("agentPolicy")}</h2>
      <p>{t("policyScope")}</p>
      <div className="setting-card">
        {(
          [
            ["mode", orchestrationModes],
            ["participation", participationModes],
            ["report", reportModes],
          ] as const
        ).map(([name, options]) => (
          <label className="settings-row" key={name} id={`pref-policy_${name}`}>
            <strong>{t(`policy_${name}`)}</strong>
            <Dropdown
              label={t(`policy_${name}`)}
              disabled={saving}
              value={value[name]}
              onChange={(next) => void update({ [name]: next })}
              options={options.map((value) => ({
                value,
                label: t(`policy_${value}`),
              }))}
            />
          </label>
        ))}
        {value.report === "manual" ? (
          <p>{t("reporterManual")}</p>
        ) : (
          <>
            <label className="settings-row" id="pref-policyReporter">
              <strong>{t("policyReporter")}</strong>
              <Dropdown
                label={t("policyReporter")}
                disabled={saving || (!models.length && !value.reporter)}
                value={stale ? "!" : (value.reporter?.model ?? "")}
                onChange={(model) => {
                  if (model) void update({ reporter: { instanceId, model } });
                  else void update({}, true);
                }}
                options={[
                  { value: "", label: t("reporterDefault") },
                  ...(stale
                    ? [
                        {
                          value: "!",
                          label: value.reporter?.model ?? "",
                          disabled: true,
                        },
                      ]
                    : []),
                  ...models.map((m) => ({
                    value: m.id,
                    label: `Codex / ${m.id}`,
                  })),
                ]}
              />
            </label>
            {stale || !models.length ? (
              <p role="status">{t("reporterUnavailable")}</p>
            ) : (
              <p>{t("reporterFacts")}</p>
            )}
          </>
        )}
        <label className="settings-row" id="pref-policyParallel">
          <strong>{t("policyParallel")}</strong>
          <Dropdown
            label={t("policyParallel")}
            disabled={saving}
            value={value.parallel}
            onChange={(parallel) => void update({ parallel })}
            options={[1, 2, 3].map((value) => ({
              value,
              label: String(value),
            }))}
          />
        </label>
        <label className="settings-row" id="pref-policyThreshold">
          <strong>{t("policyThreshold")}</strong>
          <Dropdown
            label={t("policyThreshold")}
            disabled={saving}
            value={value.threshold}
            onChange={(threshold) => void update({ threshold })}
            options={Array.from({ length: 51 }, (_, i) => ({
              value: i + 50,
              label: `${i + 50}%`,
            }))}
          />
        </label>
      </div>
      <p>{t("policyApproval")}</p>
      {failed && <p role="alert">{t(failed)}</p>}
    </section>
  );
}
