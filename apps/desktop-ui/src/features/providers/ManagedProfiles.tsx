import { useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import {
  auxiliaryRoles,
  emptyManagedSettings,
  isManagedSettings,
  managedNameKey,
  projectChatOnly,
  remoteAgent,
  runtimeNames,
  type ManagedAgentProfile,
  type ManagedSettings,
  type ProviderSettings,
} from "@corax/protocol";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { Switch } from "../preferences/Controls.js";
import { apiModels } from "./model-label.js";
import type { ProviderProps, RunProvider } from "./provider-view.js";
import "./managed.css";

type Option = { value: string; label: string };
export function targetOptions(
  providers?: ProviderSettings,
  models: ProviderProps["models"] = [],
): Option[] {
  const catalog = models
    .filter((m) => !m.id.startsWith("remote:"))
    .map((m) => m.id);
  const imported =
    providers?.localProviders?.find((p) => p.id === "codex") ??
    (providers?.local?.id === "codex" ? providers.local : undefined);
  const native = catalog.length ? catalog : (imported?.models ?? []);
  return [
    ...native.map((value) => ({ value, label: "Codex · " + value })),
    ...apiModels(providers).map(({ value, name }) => {
      const agent = remoteAgent(value);
      return {
        value,
        label:
          agent && !name.startsWith(runtimeNames[agent])
            ? runtimeNames[agent] + " · " + name
            : name,
      };
    }),
  ];
}

export function ManagedProfiles({
  providers,
  models,
  t,
  run,
}: ProviderProps & { run: RunProvider }) {
  const state = providers?.managed ?? emptyManagedSettings();
  const [draft, edit] = useState<ManagedAgentProfile>();
  const [invalid, setInvalid] = useState(false);
  const targets = targetOptions(providers, models);
  const save = async (change: Partial<ManagedSettings>) => {
    const settings = { ...state, ...change };
    const valid = isManagedSettings(settings);
    setInvalid(!valid);
    if (
      valid &&
      (await run(
        { type: "provider.manage", action: "managed", settings },
        "roleSaved",
      ))
    )
      edit(undefined);
  };
  const replace = (next: ManagedAgentProfile) => {
    const profiles = state.profiles
      .filter((row) => row.id !== next.id)
      .map((row) =>
        row.target === next.target && next.enabled
          ? { ...row, enabled: false }
          : row,
      );
    return save({ profiles: [...profiles, next] });
  };
  const missing = (value: string, options: Option[]) =>
    value && !options.some((o) => o.value === value)
      ? [{ value, label: t("executorMissing"), disabled: true }]
      : [];
  const duplicate =
    draft &&
    state.profiles.some(
      (row) =>
        row.id !== draft.id &&
        managedNameKey(row.name) === managedNameKey(draft.name),
    );
  return (
    <div className="managed-settings">
      <h2>{t("managedTitle")}</h2>
      <p>{t("managedHelp")}</p>
      {invalid && <p role="alert">{t("managedInvalid")}</p>}
      {state.profiles.map((row) => (
        <div key={row.id} className="managed-row">
          <div>
            <strong>{row.name}</strong>
            <p>
              {targets.find((x) => x.value === row.target)?.label ??
                t("executorMissing")}
            </p>
          </div>
          <Button
            type="button"
            className="field-control"
            disabled={!!draft}
            onClick={() => edit(row)}
          >
            {t("managedEdit")}
          </Button>
          <Switch
            label={t("managedActive") + " · " + row.name}
            checked={row.enabled}
            disabled={!!draft}
            onChange={(enabled) => void replace({ ...row, enabled })}
          />
        </div>
      ))}
      {draft ? (
        <div className="setting-card managed-editor">
          <label>
            {t("managedName")}
            <Input
              maxLength={64}
              value={draft.name}
              onChange={(e) => edit({ ...draft, name: e.currentTarget.value })}
            />
          </label>
          {duplicate && <p role="alert">{t("managedDuplicate")}</p>}
          <Dropdown
            label={t("managedTarget")}
            value={draft.target}
            options={[...missing(draft.target, targets), ...targets]}
            onChange={(target) => {
              const next = { ...draft, target, disabledMcp: [] };
              delete next.reviewSource;
              edit(next);
            }}
          />
          {(["requireApproval", "readOnlyWorkflows", "enabled"] as const).map(
            (key) => (
              <div className="managed-row" key={key}>
                <span>{t(`managed_${key}`)}</span>
                <Switch
                  label={t(`managed_${key}`)}
                  checked={draft[key]}
                  onChange={(value) => edit({ ...draft, [key]: value })}
                />
              </div>
            ),
          )}
          {!draft.target.startsWith("remote:") && (
            <div className="managed-row">
              <span>{t("managedReview")}</span>
              <Dropdown
                label={t("managedReview")}
                value={draft.reviewSource ?? "default"}
                options={[
                  { value: "default", label: t("managedInherited") },
                  { value: "builtin", label: t("managedBuiltin") },
                  { value: "off", label: t("managedDisabled") },
                ]}
                onChange={(value) => {
                  const next = { ...draft };
                  if (value === "builtin" || value === "off")
                    next.reviewSource = value;
                  else delete next.reviewSource;
                  edit(next);
                }}
              />
            </div>
          )}
          {remoteAgent(draft.target) && (
            <div className="managed-row">
              <span>{t("managedIdle")}</span>
              <Dropdown
                label={t("managedIdle")}
                value={draft.idleSeconds}
                options={[30, 60, 300, 600, 1800].map((value) => ({
                  value,
                  label: t("managedSeconds").replace("{n}", String(value)),
                }))}
                onChange={(idleSeconds) => edit({ ...draft, idleSeconds })}
              />
            </div>
          )}
          {remoteAgent(draft.target) === "codex" && (
            <>
              <p>{t("managedExtensions")}</p>
              {draft.disabledMcp.map((name) => (
                <div key={name} className="managed-row">
                  <span>{name}</span>
                  <Button
                    type="button"
                    className="field-control"
                    onClick={() =>
                      edit({
                        ...draft,
                        disabledMcp: draft.disabledMcp.filter(
                          (id) => id !== name,
                        ),
                      })
                    }
                  >
                    {t("managedRestore")}
                  </Button>
                </div>
              ))}
            </>
          )}
          <div className="managed-actions">
            <Button
              type="button"
              className="field-control"
              disabled={
                !draft.name.trim() ||
                !!duplicate ||
                !targets.some((x) => x.value === draft.target)
              }
              onClick={() =>
                void replace({ ...draft, name: draft.name.trim() })
              }
            >
              {t("managedSave")}
            </Button>
            <Button
              type="button"
              className="field-control"
              onClick={() => edit(undefined)}
            >
              {t("extCancel")}
            </Button>
            {state.profiles.some((row) => row.id === draft.id) && (
              <Button
                type="button"
                className="field-control danger-control"
                onClick={() =>
                  void save({
                    profiles: state.profiles.filter(
                      (row) => row.id !== draft.id,
                    ),
                  })
                }
              >
                {t("managedRemove")}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <Button
          type="button"
          className="field-control"
          disabled={!targets.length || state.profiles.length >= 24}
          onClick={() =>
            edit({
              id: crypto.randomUUID(),
              name: "",
              target: targets[0].value,
              enabled: true,
              requireApproval: false,
              readOnlyWorkflows: false,
              disabledMcp: [],
              idleSeconds: 300,
            })
          }
        >
          {t("managedAdd")}
        </Button>
      )}
      <h2>{t("managedRoles")}</h2>
      <p>{t("managedRolesHelp")}</p>
      {auxiliaryRoles.map((role) => {
        const options = targets.filter(
          (item) =>
            role === "fallback" ||
            (item.value.startsWith("remote:") && !projectChatOnly(item.value)),
        );
        return (
          <div key={role} className="managed-row">
            <span>{t(`managed_${role}`)}</span>
            <Dropdown
              disabled={!!draft}
              value={state[role]}
              label={t(`managed_${role}`)}
              options={[
                { value: "", label: t("managedNone") },
                ...missing(state[role], options),
                ...options,
              ]}
              onChange={(value) => void save({ [role]: value })}
            />
          </div>
        );
      })}
      <div className="managed-row">
        <span>{t("managedMcpPolicy")}</span>
        <Dropdown
          disabled={!!draft}
          value={state.mcpOutput}
          label={t("managedMcpPolicy")}
          options={[
            { value: "reject", label: t("managedReject") },
            { value: "redact", label: t("managedRedact") },
          ]}
          onChange={(mcpOutput) => void save({ mcpOutput })}
        />
      </div>
      <p>{t("managedPolicyHelp")}</p>
    </div>
  );
}
