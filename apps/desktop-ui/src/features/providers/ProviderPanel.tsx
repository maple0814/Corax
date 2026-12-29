import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { Fieldset } from "@base-ui/react/fieldset";
import { useState } from "react";
import {
  type ProviderCommand,
  type ProviderSettings,
  type ModelOption,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
import { Icon } from "../../components/Icon.js";
import { AgentMark } from "../../components/AgentMark.js";
import { DefaultAgentPicker } from "./DefaultAgentPicker.js";
import { RolePicker } from "./RolePicker.js";
import { ProviderForm, type Editor } from "./ProviderForm.js";
import { CodexAuthPanel, type AgentAuthRequest } from "./CodexAuthPanel.js";
import {
  AgentConnectionCatalog,
  type AgentConnectionChoice,
} from "./AgentConnectionCatalog.js";
import { providerLabel } from "./model-label.js";
import { modelBrandForId } from "./model-brand.js";
import { Modal } from "../../components/ui/Modal.js";
import "./providers.css";

export type ProviderProps = Localized & {
  models?: ModelOption[];
  providers?: ProviderSettings;
  apiEnabled?: boolean;
  manageProvider?: (command: ProviderCommand) => Promise<boolean>;
  probeProvider?: (
    command: Extract<ProviderCommand, { action: "probe" }>,
  ) => Promise<
    | { ok: true; probe: import("@corax/protocol").ProviderProbe }
    | { ok: false; error: TranslationKey }
  >;
  providerError?: TranslationKey;
  providerBusy?: boolean;
  agentAuth?: AgentAuthRequest;
  agentAuthScope?: string;
  agentAuthLocked?: boolean;
};

export function ProviderPanel(
  props: ProviderProps & { section: "providers" | "roles" },
) {
  const { t, providers, manageProvider, providerError } = props;
  const [editor, setEditor] = useState<Editor>();
  const [genericOpen, setGenericOpen] = useState(false);
  const [probeModels, setProbeModels] = useState<string[]>([]);
  const [probeError, setProbeError] = useState<TranslationKey>();
  const [probeSuccess, setProbeSuccess] = useState<"test" | "models">();
  const [probeBusy, setProbeBusy] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const [selectedAgent, setSelectedAgent] =
    useState<AgentConnectionChoice>("codex");
  const busy = !!props.providerBusy;
  const [notice, setNotice] = useState<TranslationKey>();
  const [roleAction, setRoleAction] = useState(false);
  const reset = () => {
    setEditor(undefined);
    setRemoving(undefined);
    setNotice(undefined);
  };
  const closeGeneric = () => {
    setGenericOpen(false);
    setProbeModels([]);
    setProbeError(undefined);
    setProbeSuccess(undefined);
    setProbeBusy(false);
  };
  const probe = async (cmd: Extract<ProviderCommand, { action: "probe" }>) => {
    if (!props.probeProvider || probeBusy) return;
    setProbeBusy(true);
    setProbeError(undefined);
    setProbeSuccess(undefined);
    if (cmd.mode === "models") setProbeModels([]);
    try {
      const result = await props.probeProvider(cmd);
      if (result.ok) {
        setProbeSuccess(cmd.mode);
        if (cmd.mode === "models") setProbeModels(result.probe.models);
      } else setProbeError(result.error);
    } catch {
      setProbeError("providerUnknown");
    } finally {
      setProbeBusy(false);
    }
  };
  const run = async (cmd: ProviderCommand, success?: TranslationKey) => {
    if (!manageProvider || busy) return;
    setRoleAction(cmd.action === "roles" || cmd.action === "main");
    setNotice(undefined);
    if (await manageProvider(cmd)) {
      if (cmd.action !== "roles" && cmd.action !== "main") reset();
      setNotice(success);
    }
  };
  const status = providerError ? (
    <p role="alert">{t(providerError)}</p>
  ) : notice ? (
    <p role="status">{t(notice)}</p>
  ) : null;
  const selectAgent = (choice: AgentConnectionChoice) => {
    setSelectedAgent(choice);
    if (choice === "generic") {
      reset();
      setGenericOpen(true);
    } else if (editor) {
      reset();
    }
  };
  return (
    <>
      {props.section === "providers" && (
        <section
          id="providers"
          className="settings-section-panel provider-panel"
        >
          <div className="settings-section-title">
            <div>
              <h2>{t("providerTitle")}</h2>
              <p>{t("providerHint")}</p>
            </div>
            {manageProvider && providers && !providers.pending && (
              <Button
                className="provider-add provider-primary"
                type="button"
                disabled={busy || !!editor || !!removing}
                onClick={() => {
                  selectAgent("generic");
                }}
              >
                <Icon name="plus" size={15} />
                {t("providerAdd")}
              </Button>
            )}
          </div>
          <AgentConnectionCatalog
            t={t}
            disabled={!manageProvider || busy || !!editor || !!removing}
            selected={selectedAgent}
            onSelect={selectAgent}
          />
          <div className="provider-section-heading provider-detail-heading">
            <h3>{t("providerConnectionDetails")}</h3>
            <p>{t("providerConnectionDetailsHint")}</p>
          </div>
          {selectedAgent === "codex" ? (
            <CodexAuthPanel
              key={props.agentAuthScope ?? "offline"}
              t={t}
              request={props.agentAuth}
              locked={props.agentAuthLocked}
            />
          ) : selectedAgent !== "generic" ? (
            <div className="provider-selection-note">
              <AgentMark kind={selectedAgent} size={25} />
              <p>{t("providerAgentSelectionNotAvailable")}</p>
            </div>
          ) : null}
          {!manageProvider ? (
            <p>{t("providerOffline")}</p>
          ) : (
            <Fieldset.Root disabled={busy} aria-busy={busy}>
              {providers?.pending && (
                <div className="provider-actions">
                  <p>{t("provider_cleanup")}</p>
                  <Button
                    type="button"
                    onClick={() =>
                      void run(
                        { type: "provider.manage", action: "cleanup" },
                        "providerCleaned",
                      )
                    }
                  >
                    {t("providerCleanup")}
                  </Button>
                </div>
              )}
              {providers && (
                <div className="provider-section-heading">
                  <h3>{t("providerApiConnections")}</h3>
                  <p>{t("providerGenericHint")}</p>
                </div>
              )}
              {providers &&
                providers.providers.length === 0 &&
                !editor &&
                !providers.pending && (
                  <p className="provider-empty">{t("providerEmpty")}</p>
                )}
              {providers?.providers.map((p) => (
                <article key={p.id}>
                  <Disclosure>
                    <DisclosureTitle>
                      <AgentMark kind="api" size={20} />
                      <strong>{providerLabel(p, providers)}</strong>
                      <span>
                        {t("model")} · {p.models.length}
                      </span>
                    </DisclosureTitle>
                    <p>
                      {t("apiConnectionId")} <code>{p.id}</code>
                    </p>
                    <ul>
                      {p.models.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </Disclosure>
                  <p className="provider-address">{p.baseUrl}</p>
                  {removing === p.id ? (
                    <>
                      <p>{t("providerRemoveHint")}</p>
                      <div className="provider-actions">
                        <Button
                          type="button"
                          className="provider-danger"
                          onClick={() =>
                            void run(
                              {
                                type: "provider.manage",
                                action: "remove",
                                id: p.id,
                              },
                              "providerRemoved",
                            )
                          }
                        >
                          {t("providerConfirm")}
                        </Button>
                        <Button type="button" onClick={reset}>
                          {t("providerCancel")}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="provider-actions">
                      <Button
                        type="button"
                        disabled={!!editor}
                        onClick={() =>
                          void run(
                            {
                              type: "provider.manage",
                              action: "refresh",
                              id: p.id,
                            },
                            "providerRefreshed",
                          )
                        }
                      >
                        {t("providerRefresh")}
                      </Button>
                      <Button
                        type="button"
                        disabled={!!editor}
                        onClick={() => {
                          reset();
                          setEditor(p);
                        }}
                      >
                        {t("providerEdit")}
                      </Button>
                      <Button
                        type="button"
                        disabled={!!editor}
                        onClick={() => {
                          reset();
                          setRemoving(p.id);
                        }}
                      >
                        {t("providerRemove")}
                      </Button>
                    </div>
                  )}
                  {editor !== "new" && editor?.id === p.id && (
                    <div className="provider-editor">
                      <ProviderForm
                        t={t}
                        busy={busy}
                        editor={editor}
                        onClose={reset}
                        onSave={(cmd) => void run(cmd, "providerSaved")}
                      />
                    </div>
                  )}
                </article>
              ))}
              {!roleAction && status}
              {providerError && (
                <Button
                  type="button"
                  onClick={() =>
                    void run({ type: "provider.manage", action: "list" })
                  }
                >
                  {t("providerReload")}
                </Button>
              )}
              {!providers && !providerError && (
                <p role="status">{t("providerLoading")}</p>
              )}
            </Fieldset.Root>
          )}
        </section>
      )}
      <Modal
        open={genericOpen}
        label={t("providerAdd")}
        className="provider-modal"
        onDismiss={closeGeneric}
      >
        <div className="provider-modal-content">
          <header className="provider-modal-header">
            <div className="provider-modal-heading">
              <span className="provider-modal-mark">
                <AgentMark kind="api" size={19} />
              </span>
              <div>
                <p className="provider-modal-eyebrow">
                  {t("providerModalEyebrow")}
                </p>
                <h2>{t("providerAdd")}</h2>
                <p className="provider-modal-description">
                  {t("providerGenericHint")}
                </p>
              </div>
            </div>
            <Button
              className="provider-modal-close"
              type="button"
              aria-label={t("providerModalClose")}
              title={t("providerModalClose")}
              onClick={closeGeneric}
            >
              <Icon name="close" size={16} />
            </Button>
          </header>
          <div className="provider-modal-layout">
            <section className="provider-modal-form">
              <ProviderForm
                t={t}
                busy={busy || probeBusy}
                editor="new"
                modal
                onClose={closeGeneric}
                onSave={(cmd) => {
                  closeGeneric();
                  void run(cmd, "providerSaved");
                }}
                onProbe={(cmd) => void probe(cmd)}
                probeBusy={probeBusy}
                probeError={probeError}
                probeSuccess={probeSuccess}
              />
            </section>
            <aside className="provider-modal-models">
              <div className="provider-preview-heading">
                <div>
                  <h3>{t("providerPreviewTitle")}</h3>
                  <p>{t("providerPreviewHint")}</p>
                </div>
                {probeModels.length > 0 && (
                  <span className="provider-preview-count" aria-live="polite">
                    {probeModels.length} {t("providerModelsCountLabel")}
                  </span>
                )}
              </div>
              {!probeModels.length ? (
                <div className="provider-preview-empty">
                  <AgentMark kind="api" size={24} />
                  <p>{t("providerPreviewEmpty")}</p>
                </div>
              ) : (
                <ul className="provider-preview-list">
                  {probeModels.map((model) => (
                    <li key={model}>
                      <AgentMark kind={modelBrandForId(model)} size={17} />
                      <code title={model}>{model}</code>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        </div>
      </Modal>
      {props.section === "roles" && (
        <section id="roles" className="settings-section-panel provider-panel">
          <div className="settings-section-title">
            <div>
              <h2>{t("roleTitle")}</h2>
              <p>{t("executorHint")}</p>
            </div>
          </div>
          <Fieldset.Root disabled={!providers || !manageProvider || busy}>
            <DefaultAgentPicker
              t={t}
              providers={providers}
              change={(main) =>
                void run(
                  { type: "provider.manage", action: "main", main },
                  "mainSaved",
                )
              }
            />
            {(["plan", "exec"] as const).map((role) => (
              <RolePicker
                key={role}
                {...props}
                role={role}
                change={(value) =>
                  void run(
                    {
                      type: "provider.manage",
                      action: "roles",
                      plan: providers?.plan ?? "",
                      exec: providers?.exec ?? "",
                      [role]: value,
                    },
                    "roleSaved",
                  )
                }
              />
            ))}
            {(roleAction || providerError) && status}
          </Fieldset.Root>
        </section>
      )}
    </>
  );
}
