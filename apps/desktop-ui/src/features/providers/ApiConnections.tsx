import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { useState } from "react";
import type { ProviderInfo, ProviderSettings } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { ModelChecks } from "./ModelChecks.js";
import { statusKeys } from "./check-status.js";
import { auxiliaryRoles, remoteRef, runtimeNames } from "@corax/protocol";
import { Icon } from "../../components/Icon.js";
import { transportLabel } from "./transports.js";

import { providerLabel } from "./model-label.js";
import { ProviderMark, ProviderModels } from "./ProviderModels.js";
import type { RunProvider } from "./provider-view.js";

type Props = Localized & {
  selected?: string;
  draftModelId?: string;
  select: (id: string) => void;
  settings: ProviderSettings;
  disabled: boolean;
  run: RunProvider;
  edit: (provider: ProviderInfo, button: HTMLButtonElement) => void;
};
export function ApiConnections(props: Props) {
  const { t, settings } = props;
  const [visited, remember] = useState(new Set<string>());
  const current =
    settings.providers.find((p) => p.id === props.selected) ??
    settings.providers[0];
  return (
    <section
      className="provider-group"
      aria-labelledby="api-connections-heading"
    >
      <h3 id="api-connections-heading" className="sr-only">
        {t("providerApiConnections")}
      </h3>
      <div id="pref-providerApiConnections" className="station-grid">
        {current && (
          <>
            <nav aria-label={t("refreshStations")}>
              {settings.providers.map((provider) => (
                <Button
                  key={provider.id}
                  disabled={props.disabled}
                  aria-current={current === provider ? "page" : undefined}
                  onClick={() => {
                    remember((prev) => new Set([...prev, current.id]));
                    props.select(provider.id);
                  }}
                >
                  <span aria-hidden="true">
                    {Array.from(provider.name.trim()).at(-1)}
                  </span>
                  <strong>
                    <bdi title={provider.id}>
                      {providerLabel(provider, settings)}
                    </bdi>
                    <small>
                      {t("refreshModels")} ·{" "}
                      {provider.routing?.checks.filter(
                        (c) => c.status === "passed",
                      ).length ?? provider.models.length}
                    </small>
                  </strong>
                </Button>
              ))}
            </nav>
            {settings.providers.map((provider) => (
              <div hidden={current !== provider} key={provider.id}>
                {(current === provider || visited.has(provider.id)) && (
                  <ApiRow {...props} provider={provider} />
                )}
              </div>
            ))}{" "}
          </>
        )}
        {!settings.providers.length && (
          <div className="provider-empty">
            <div className="provider-example-marks">
              <ProviderMark kind="deepseek" size={20} />
              <ProviderMark kind="glm" size={20} />
              <ProviderMark kind="qwen" size={20} />
            </div>
            <div>
              <strong>{t("providerEmpty")}</strong>
              <p>{t("providerApiHint")}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function ApiRow({
  t,
  settings,
  disabled,
  run,
  edit,
  provider,
  draftModelId,
}: Props & { provider: ProviderInfo }) {
  const [history, setHistory] = useState(false);
  const [removing, confirm] = useState(false);
  const { id, baseUrl, models, modelAgents } = provider;
  const usesStation = (target?: string) =>
    target?.startsWith(remoteRef(id, ""));
  const linked = [
    usesStation(settings.main) && t("refreshDefault"),
    usesStation(draftModelId) && t("refreshDraft"),
    usesStation(settings.plan) && t("rolePlan"),
    usesStation(settings.exec) && t("roleExec"),
    ...auxiliaryRoles.map(
      (role) => usesStation(settings.managed?.[role]) && t(`managed_${role}`),
    ),
    ...(settings.managed?.profiles
      .filter((p) => usesStation(p.target))
      .map((p) => p.name) ?? []),
  ].filter(Boolean);
  return (
    <article className="station-detail">
      <h2>{providerLabel(provider, settings)}</h2>
      <div className="catalog-tabs">
        <Button aria-pressed={!history} onClick={() => setHistory(false)}>
          {t("refreshLink")}
        </Button>
        <Button aria-pressed={history} onClick={() => setHistory(true)}>
          {t("refreshChecks")}
        </Button>
      </div>
      {history && (
        <div className="station-checks">
          <small>
            {t("apiConnectionId")} · {id}
          </small>
          {!provider.routing?.checks.length && <p>{t("refreshEmpty")}</p>}
          {provider.routing?.checks.map((check) => (
            <div key={check.model}>
              <strong>{check.model}</strong>
              <small>
                {check.agents.map((a) => runtimeNames[a]).join(" · ")} ·{" "}
                {t(statusKeys[check.status])}
              </small>
            </div>
          ))}
        </div>
      )}
      <div hidden={history}>
        <div className="station-connection">
          <span>{t("refreshSite")}</span>
          <code>{baseUrl}</code>
          <span>{t("refreshMask")}</span>
          <code>••••••••••</code>
          <span>{t("studioProvider")}</span>
          <span>{transportLabel(t, provider.transport)}</span>
        </div>
        <div className="provider-api-tools">
          {removing ? (
            <div className="provider-confirm">
              <p>{t("providerRemoveHint")}</p>
              {!!linked.length && (
                <p>
                  {t("refreshAffected")} · {linked.join(" · ")}
                </p>
              )}
              <div className="provider-actions">
                <Button
                  type="button"
                  disabled={disabled}
                  onClick={() => confirm(false)}
                >
                  {t("providerCancel")}
                </Button>
                <Button
                  type="button"
                  className="provider-danger"
                  disabled={disabled}
                  onClick={() =>
                    void run(
                      { type: "provider.manage", action: "remove", id },
                      "providerRemoved",
                    )
                  }
                >
                  {t("providerConfirm")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="provider-actions">
              {!provider.routing && (
                <Button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void run(
                      { type: "provider.manage", action: "refresh", id },
                      "providerRefreshed",
                    )
                  }
                >
                  <Icon name="reconnect" size={14} />
                  {t("providerRefresh")}
                </Button>
              )}
              <Button
                type="button"
                disabled={disabled}
                onClick={(e) => edit(provider, e.currentTarget)}
              >
                {t("routeEdit")}
              </Button>
              <Button
                type="button"
                className="provider-danger"
                disabled={disabled}
                onClick={() => confirm(true)}
              >
                {t("providerRemove")}
              </Button>
            </div>
          )}
        </div>
        {provider.routing && (
          <ModelChecks
            key={provider.routing.revision}
            t={t}
            provider={provider}
            busy={disabled || removing}
            run={run}
          />
        )}
        <Disclosure>
          <DisclosureTitle>{t("refreshModels")}</DisclosureTitle>
          <ProviderModels
            t={t}
            models={
              provider.routing?.checks
                .filter((c) => c.status === "passed")
                .map((c) => c.model) ?? models
            }
            modelAgents={modelAgents}
            meters={provider.meters}
            reasoningEfforts={provider.reasoningEfforts}
            onWindow={(model, window) =>
              run(
                {
                  type: "provider.manage",
                  action: "window",
                  id,
                  model,
                  window,
                },
                "meterSaved",
              )
            }
            disabled={disabled || removing}
          />
        </Disclosure>
      </div>
    </article>
  );
}
