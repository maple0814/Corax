import { Button } from "@base-ui/react/button";
import { Dialog } from "@base-ui/react/dialog";
import { useModalBackground } from "./ui/ModalBackground.js";
import {
  PolicyPanel,
  type PolicyApi,
} from "../features/workbench/PolicyPanel.js";
import {
  ProviderPanel,
  type ProviderProps,
} from "../features/providers/ProviderPanel.js";
import {
  ExtensionPanel,
  type ExtensionApi,
} from "../features/extensions/ExtensionPanel.js";
import {
  MemoryInspector,
  type MemoryApi,
} from "../features/memory/MemoryInspector.js";
import { useLayoutEffect, useRef, useState } from "react";
import { CORAX_VERSION } from "@corax/protocol";
import type { ReactElement } from "react";
import { SettingsNavigation, sections } from "./SettingsNavigation.js";
import { composingKey } from "../features/preferences/keyboard.js";
import type {
  LocalizedView,
  Workspace,
  SettingsSection,
} from "../app/workbench.js";
import { BrandMark, Icon } from "./Icon.js";
import { StorageSettingsPanel } from "../features/preferences/StorageSettingsPanel.js";
import type { StorageApi } from "../runner/storage.js";
import { GeneralSettingsPanel } from "../features/preferences/GeneralSettingsPanel.js";
import { MonitorSettingsPanel } from "../features/preferences/MonitorSettingsPanel.js";
import { AppearanceSettingsPanel } from "../features/preferences/AppearanceSettingsPanel.js";
import { UninstallCoraxPanel } from "../features/preferences/UninstallCoraxPanel.js";
import type {
  AppearancePreferences,
  GeneralPreferences,
} from "../features/preferences/model.js";
import type { UninstallApi } from "../runner/uninstall.js";

import { ChannelPanel } from "../features/channels/ChannelPanel.js";
import type { ChannelApi } from "../features/channels/use-channels.js";
type Props = LocalizedView &
  ProviderProps & {
    policyApi?: PolicyApi;
    channelApi?: ChannelApi;
    storage?: StorageApi;
    workspaceFailure?: import("../i18n/index.js").TranslationKey;
    generalPreferences: GeneralPreferences;
    appearancePreferences: AppearancePreferences;
    updateGeneral: (change: Partial<GeneralPreferences>) => void;
    updateAppearance: (change: Partial<AppearancePreferences>) => void;
    resetAppearance: () => void;
    preferencesStorageFailed: boolean;
    onBack: () => void;
    active: SettingsSection;
    onSelect: (value: SettingsSection) => void;
    workspace?: Workspace;
    onChoose: () => void;
    additionalProject?: boolean;
    busy: boolean;
    extension?: ExtensionApi;
    memory?: MemoryApi;
    memoryModel?: string;
    sessionId?: string;
    backup?: () => Promise<string>;
    codexVersion?: string;
    uninstall?: UninstallApi;
    onExit: () => void;
  };

export function SettingsPage({
  t,
  language,
  generalPreferences,
  appearancePreferences,
  updateGeneral,
  updateAppearance,
  resetAppearance,
  preferencesStorageFailed,
  models,
  providers,
  openSetup,
  providerDiscovery,
  manageProvider,
  probeProvider,
  providerError,
  providerBusy,
  agentAuth,
  agentAuthScope,
  channelApi,
  workspaceFailure,
  policyApi,
  storage,
  apiEnabled,
  active,
  onSelect,
  workspace,
  onChoose,
  additionalProject,
  busy,
  onBack,
  backup,
  extension,
  memory,
  memoryModel,
  sessionId,
  codexVersion,
  uninstall,
  onExit,
}: Props): ReactElement {
  useModalBackground(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<string>();
  useLayoutEffect(() => {
    if (!target) return;
    const row = dialog.current?.querySelector<HTMLElement>(`#pref-${target}`);
    row?.scrollIntoView({ block: "center" });
    const control =
      row?.querySelector<HTMLElement>("button, input") ??
      row?.nextElementSibling?.querySelector<HTMLElement>("button");
    control?.focus({ preventScroll: true });
    row?.classList.add("pref-highlight");
    const timer = window.setTimeout(() => {
      row?.classList.remove("pref-highlight");
      setTarget(undefined);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
      row?.classList.remove("pref-highlight");
    };
  }, [active, target]);
  const [snapshot, setSnapshot] = useState<string>();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!backup || saving) return;
    setSaving(true);
    try {
      setSnapshot(await backup());
    } catch {
      setSnapshot("failed");
    } finally {
      setSaving(false);
    }
  };
  const workspaceScope = ![
    "general",
    "monitor",
    "appearance",
    "keybindings",
    "storage",
    "providers",
    "channels",
    "roles",
    "orchestration",
    "about",
  ].includes(active);
  const coraxScope = [
    "providers",
    "roles",
    "orchestration",
    "channels",
  ].includes(active);
  return (
    <Dialog.Root
      open
      onOpenChange={(open, details) => {
        if (open) return;
        const event = details.event;
        if (
          event instanceof KeyboardEvent &&
          (composingKey(event) || event.repeat)
        ) {
          details.cancel();
          return;
        }
        onBack();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="settings-backdrop" />
        <Dialog.Popup
          render={<dialog open ref={dialog} />}
          className="settings-page"
          aria-label={t("settings")}
          onKeyDown={(e) => {
            if (e.key === "Escape" && (composingKey(e.nativeEvent) || e.repeat))
              e.preventDefault();
          }}
        >
          <SettingsNavigation
            t={t}
            active={active}
            onSelect={(next, key) => {
              setTarget(key);
              onSelect(next);
            }}
            connected={!!memory || !!extension}
          />
          <div className="settings-workspace">
            <header className="settings-toolbar" data-tauri-drag-region="">
              <span>{t("settings")}</span>
              <Icon name="right" size={14} />
              <h1>{t(sections[active][0])}</h1>
              <Button
                type="button"
                className="icon-button settings-back-button"
                onClick={onBack}
                aria-label={t("leaveSettings")}
                title={t("backToChat")}
              >
                <Icon name="close" size={18} />
              </Button>
            </header>
            <div className="settings-scroll" key={active}>
              <div className="settings-content">
                {preferencesStorageFailed && (
                  <p className="preference-save-warning" role="status">
                    {t("preferencesNotSaved")}
                  </p>
                )}
                {workspaceFailure && <p role="alert">{t(workspaceFailure)}</p>}
                {workspaceScope && (
                  <div className="scope-label">
                    {t("settingsScope")}
                    <Button
                      type="button"
                      title={workspace?.path}
                      disabled={busy}
                      onClick={onChoose}
                    >
                      {workspace?.name ?? t("chooseWorkspace")}
                      <Icon name="chevron" size={14} />
                    </Button>
                  </div>
                )}
                {coraxScope && (
                  <div className="scope-label">
                    {t("settingsScope")}
                    <span>{t("appScope")}</span>
                  </div>
                )}
                {active === "project" && (
                  <section className="settings-section-panel" id="project">
                    <h2>{t("projectInfo")}</h2>
                    <div className="setting-card">
                      <div className="settings-row">
                        <div>
                          <strong>{t("projectPath")}</strong>
                          <p>{workspace?.path ?? t("notConnected")}</p>
                        </div>
                        <Button
                          className="field-control"
                          type="button"
                          disabled={busy}
                          onClick={onChoose}
                        >
                          {t(
                            additionalProject
                              ? "addProject"
                              : workspace
                                ? "changeProject"
                                : "chooseFolder",
                          )}
                        </Button>
                      </div>
                      {workspace && (
                        <div className="settings-row">
                          <strong>{t("currentBranch")}</strong>
                          <span>
                            {workspace.gitBranch ?? t("branchUnknown")}
                          </span>
                        </div>
                      )}
                    </div>
                  </section>
                )}
                {active === "general" && (
                  <GeneralSettingsPanel
                    t={t}
                    language={language}
                    preferences={generalPreferences}
                    update={updateGeneral}
                  />
                )}
                {active === "storage" && (
                  <>
                    <StorageSettingsPanel
                      key={storage?.instance}
                      t={t}
                      language={language}
                      api={storage}
                      busy={busy}
                      workspace={workspace?.name}
                    />
                    <UninstallCoraxPanel
                      t={t}
                      language={language}
                      api={uninstall}
                      busy={busy}
                      onExit={onExit}
                    />
                  </>
                )}
                {active === "monitor" && (
                  <MonitorSettingsPanel
                    t={t}
                    preferences={generalPreferences}
                    update={updateGeneral}
                  />
                )}
                {active === "keybindings" && (
                  <section id="keybindings" className="settings-section-panel">
                    <h2>{t("keybindings")}</h2>
                    <div className="setting-card">
                      {(
                        [
                          ["newConversation", "K"],
                          ["search", "F"],
                          ["settings", ","],
                        ] as const
                      ).map(([key, binding]) => (
                        <div key={key} className="settings-row">
                          <strong>{t(key)}</strong>
                          <kbd>
                            {navigator.platform.startsWith("Mac")
                              ? "⌘"
                              : "Ctrl"}{" "}
                            {binding}
                          </kbd>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {active === "appearance" && (
                  <AppearanceSettingsPanel
                    t={t}
                    preferences={appearancePreferences}
                    update={updateAppearance}
                    reset={resetAppearance}
                  />
                )}
                {active === "channels" && (
                  <ChannelPanel
                    key={`${agentAuthScope}:${!!channelApi}`}
                    t={t}
                    language={language}
                    target={target}
                    api={channelApi}
                    providers={providers}
                  />
                )}
                {active === "orchestration" && (
                  <PolicyPanel api={policyApi} t={t} />
                )}
                {(active === "providers" || active === "roles") && (
                  <ProviderPanel
                    {...{
                      t,
                      models,
                      providers,
                      manageProvider,
                      probeProvider,
                      providerError,
                      providerBusy,
                      providerDiscovery,
                      openSetup,
                      agentAuth,
                      agentAuthScope,
                      agentAuthLocked: busy,
                      apiEnabled,
                    }}
                    section={active}
                  />
                )}
                {active === "history" && (
                  <section className="settings-section-panel" id="history">
                    <h2>{t("localHistory")}</h2>
                    <div className="setting-card">
                      <div className="settings-row">
                        <p>{t("backupHint")}</p>
                        <Button
                          type="button"
                          className="field-control"
                          disabled={!backup || saving}
                          onClick={() => void save()}
                        >
                          {t("saveBackup")}
                        </Button>
                      </div>
                    </div>
                    <p role="status">
                      {snapshot === "failed" ? t("backupFailed") : snapshot}
                    </p>
                  </section>
                )}
                {active === "memory" && memory && (
                  <MemoryInspector
                    key={JSON.stringify([
                      sessionId,
                      memoryModel,
                      providers?.exec,
                    ])}
                    api={memory}
                    model={memoryModel}
                    providers={providers}
                    t={t}
                    sessionId={sessionId}
                  />
                )}
                {active === "extensions" && extension && (
                  <ExtensionPanel api={extension} t={t} />
                )}
                {active === "about" && (
                  <section className="settings-section-panel" id="about">
                    <h2>{t("aboutApp")}</h2>
                    <div className="setting-card">
                      <div className="settings-row">
                        <strong className="about-brand">
                          <BrandMark size={36} />
                          Corax
                        </strong>
                        <span>{CORAX_VERSION}</span>
                      </div>
                      <div className="settings-row">
                        <strong>Codex</strong>
                        <span>{codexVersion ?? "—"}</span>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
