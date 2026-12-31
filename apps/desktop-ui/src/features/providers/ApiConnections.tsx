import { Button } from "@base-ui/react/button";
import { useState } from "react";
import type { ProviderInfo, ProviderSettings } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Icon } from "../../components/Icon.js";
import { presets, transportLabel } from "./transports.js";
import { markForProvider } from "./agent-identity.js";
import { providerLabel } from "./model-label.js";
import { ProviderMark, ModelCount, ProviderModels } from "./ProviderModels.js";
import type { RunProvider } from "./provider-view.js";

type Props = Localized & {
  settings: ProviderSettings;
  disabled: boolean;
  run: RunProvider;
  edit: (provider: ProviderInfo, button: HTMLButtonElement) => void;
};
export function ApiConnections(props: Props) {
  const { t, settings } = props;
  return (
    <section
      className="provider-group"
      aria-labelledby="api-connections-heading"
    >
      <h3 id="api-connections-heading">{t("providerApiConnections")}</h3>
      <div className="provider-list">
        {settings.providers.map((provider) => (
          <ApiRow key={provider.id} {...props} provider={provider} />
        ))}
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
}: Props & { provider: ProviderInfo }) {
  const [open, setOpen] = useState(false);
  const [removing, confirm] = useState(false);
  const { id, baseUrl, models, modelAgents } = provider;
  return (
    <article>
      <Disclosure
        className="provider-row"
        onToggle={(e) => {
          setOpen(e.currentTarget.open);
          if (!e.currentTarget.open) confirm(false);
        }}
      >
        <DisclosureTitle>
          <ProviderMark
            kind={
              provider.transport
                ? presets[provider.transport].mark
                : markForProvider(provider.name)
            }
            size={23}
          />
          <span className="provider-name">
            <strong>{providerLabel(provider, settings)}</strong>
            <small title={baseUrl}>
              {transportLabel(t, provider.transport)} · {baseUrl}
            </small>
          </span>
          <ModelCount t={t} count={models.length} />
          <Icon name="right" size={15} />
        </DisclosureTitle>
        <div className="provider-details">
          <div className="provider-api-tools">
            <p>
              {t("apiConnectionId")} <code>{id}</code>
            </p>
            {removing ? (
              <div className="provider-confirm">
                <p>{t("providerRemoveHint")}</p>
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
                <Button
                  type="button"
                  disabled={disabled}
                  onClick={(e) => edit(provider, e.currentTarget)}
                >
                  {t("providerEdit")}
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
          {open && (
            <ProviderModels
              t={t}
              models={models}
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
              onAssign={(model, agentId) =>
                void run(
                  {
                    type: "provider.manage",
                    action: "classify",
                    id,
                    model,
                    agentId,
                  },
                  "providerClassificationSaved",
                )
              }
              onReasoningEfforts={
                provider.transport === "anthropic"
                  ? undefined
                  : (model, capability) =>
                      run(
                        {
                          type: "provider.manage",
                          action: "reasoning-efforts",
                          id,
                          model,
                          capability,
                        },
                        "providerReasoningSaved",
                      )
              }
            />
          )}
        </div>
      </Disclosure>
    </article>
  );
}
