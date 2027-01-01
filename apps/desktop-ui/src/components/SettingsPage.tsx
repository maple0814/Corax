import { isExtensionPage } from "../features/extensions/categories.js";
import type { CallDesk } from "../features/composer/desk-client.js";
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
import { SettingsNavigation } from "./SettingsNavigation.js";
import { ReleaseList } from "../features/updates/Updates.js";
import { ThemeSettings } from "../features/preferences/AppearanceSettingsPanel.js";
import { sections, groups } from "../features/preferences/settings-catalog.js";
import { useSettingsTarget } from "../features/preferences/use-settings-target.js";
import { KeyboardSettingsPanel } from "../features/preferences/KeyboardSettingsPanel.js";
import { defaultPreferences } from "../features/preferences/model.js";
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
import { ConversationSettingsPanel } from "../features/preferences/ConversationSettingsPanel.js";
import { NotificationsSettingsPanel } from "../features/preferences/NotificationsSettingsPanel.js";
import { StudioSettingsPanel } from "../features/preferences/StudioSettingsPanel.js";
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
    modelCatalog?: ProviderProps["models"];
    displayedModelId?: string;
    draftModelId?: string;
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
    discovery?: CallDesk;
    memory?: MemoryApi;
    memoryModel?: string;
    sessionId?: string;
    backup?: () => Promise<string>;
    initialTarget?: import("../features/preferences/settings-catalog.js").SettingsHit;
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
  modelCatalog,
  displayedModelId,
  draftModelId,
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
  initialTarget,
  onSelect,
  workspace,
  onChoose,
  additionalProject,
  busy,
  onBack,
  backup,
  extension,
  discovery,
  memory,
  memoryModel,
  sessionId,
  uninstall,
  onExit,
}: Props): ReactElement {
  useModalBackground(true);
  const { dialog, searchHit, setHit } = useSettingsTarget(
    active,
    initialTarget,
  );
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
  const [catalog, setCatalog] = useState<
    import("../features/providers/AgentConnectionCatalog.js").CatalogSelection
  >({});
  const [trail, setTrail] = useState<SettingsSection[]>([]);
  const pageContent = useRef<HTMLDivElement>(null);
  const restoreAgent = useRef(false);
  useLayoutEffect(() => {
    if (!restoreAgent.current) return;
    restoreAgent.current = false;
    pageContent.current
      ?.querySelector<HTMLButtonElement>(
        '.agent-summary button[aria-expanded="true"]',
      )
      ?.focus();
  }, [active]);
  function navigate(page: SettingsSection) {
    if (page !== active) setTrail((prev) => [...prev, active].slice(-32));
    onSelect(page);
  }
  const heading = groups.find((g) => g.items.includes(active))?.heading;
  const { scope, title } = sections[active];
  const defaults = defaultPreferences.general;
  const generalDefaults = {
    language: defaults.language,
    timeFormat: defaults.timeFormat,
    sessionSort: defaults.sessionSort,
    showCompleted: defaults.showCompleted,
  };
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
          initialFocus={initialTarget ? false : undefined}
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
            onSelect={(hit, fromSearch) => {
              setHit(fromSearch ? hit : undefined);
              navigate(hit.id);
            }}
            workspace={workspace?.name}
            available={{ memory: !!memory }}
          />
          <div className="settings-workspace">
            <header className="settings-toolbar" data-tauri-drag-region="">
              <Button
                type="button"
                className="icon-button"
                aria-label={t("deskBack")}
                onClick={() => {
                  const prior = trail.at(-1);
                  if (prior) {
                    setHit(undefined);
                    setTrail(trail.slice(0, -1));
                    restoreAgent.current = prior === "agents";
                    onSelect(prior);
                  } else onBack();
                }}
              >
                <Icon name="back" />
              </Button>
              <span className="settings-root-label">{t("settings")}</span>
              <Icon name="right" size={14} />
              {heading && (
                <span className="settings-parent">
                  {t(heading)} <Icon name="right" size={14} />
                </span>
              )}
              <h1 tabIndex={-1}>{t(title)}</h1>
              <div className="settings-toolbar-actions">
                {active === "general" && (
                  <Button
                    type="button"
                    className="settings-reset"
                    title={t("resetGeneral")}
                    aria-label={t("resetGeneral")}
                    disabled={Object.entries(generalDefaults).every(
                      ([key, value]) =>
                        generalPreferences[key as keyof GeneralPreferences] ===
                        value,
                    )}
                    onClick={() => updateGeneral(generalDefaults)}
                  >
                    <Icon name="reconnect" size={15} />
                    <span>{t("resetPage")}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  className="icon-button settings-back-button"
                  onClick={onBack}
                  aria-label={t("leaveSettings")}
                  title={t("backToChat")}
                >
                  <Icon name="close" size={18} />
                </Button>
              </div>
            </header>
            <div className="settings-scroll" ref={pageContent} key={active}>
              <div className="settings-content">
                {preferencesStorageFailed && (
                  <p className="preference-save-warning" role="status">
                    {t("preferencesNotSaved")}
                  </p>
                )}
                {workspaceFailure && <p role="alert">{t(workspaceFailure)}</p>}
                <div className="settings-heading">
                  <strong>{t(title)}</strong>
                  {scope === "desktop" && (
                    <span>
                      <Icon name="computer" size={15} />
                      {t("thisDevice")}
                    </span>
                  )}
                  {scope === "workspace" && (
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
                  {scope === "app" && (
                    <div className="scope-label">
                      <Icon name="layers" size={15} />
                      <span>{t("refreshShared")}</span>
                    </div>
                  )}
                </div>
                {active === "project" && (
                  <section className="settings-section-panel" id="project">
                    <h2>{t("projectInfo")}</h2>
                    <div className="setting-card">
                      <div className="settings-row" id="pref-projectPath">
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
                  <>
                    <GeneralSettingsPanel
                      t={t}
                      language={language}
                      preferences={generalPreferences}
                      update={updateGeneral}
                    />
                    <section className="settings-section-panel quick-theme">
                      <ThemeSettings
                        t={t}
                        preferences={appearancePreferences}
                        update={updateAppearance}
                        quick={() => navigate("appearance")}
                      />
                    </section>
                  </>
                )}
                {active === "conversation" && (
                  <ConversationSettingsPanel
                    t={t}
                    language={language}
                    preferences={generalPreferences}
                    update={updateGeneral}
                  />
                )}
                {active === "notifications" && (
                  <NotificationsSettingsPanel
                    t={t}
                    language={language}
                    preferences={generalPreferences}
                    update={updateGeneral}
                  />
                )}
                {active === "studio" && (
                  <StudioSettingsPanel
                    t={t}
                    language={language}
                    preferences={generalPreferences}
                    update={updateGeneral}
                    models={modelCatalog ?? models ?? []}
                    displayedModelId={displayedModelId}
                    providers={providers}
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
                  <KeyboardSettingsPanel
                    t={t}
                    shortcut={generalPreferences.sendShortcut}
                  />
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
                    searchHit={searchHit}
                    api={channelApi}
                    providers={providers}
                  />
                )}
                {active === "orchestration" && (
                  <PolicyPanel api={policyApi} t={t} />
                )}
                {(active === "agents" ||
                  active === "providers" ||
                  active === "roles") && (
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
                    draftModelId={draftModelId}
                    section={active}
                    navigate={navigate}
                    selection={catalog}
                    select={setCatalog}
                  />
                )}
                {active === "history" && (
                  <section className="settings-section-panel" id="history">
                    <h2>{t("localHistory")}</h2>
                    <div className="setting-card">
                      <div className="settings-row" id="pref-saveBackup">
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
                    unassociated={!workspace}
                    api={memory}
                    model={memoryModel}
                    providers={providers}
                    t={t}
                    sessionId={sessionId}
                  />
                )}
                {isExtensionPage(active) && (
                  <ExtensionPanel
                    key={JSON.stringify([workspace?.path, agentAuthScope])}
                    page={active}
                    api={extension}
                    call={discovery}
                    providers={providers}
                    manageProvider={manageProvider}
                    t={t}
                    busy={busy}
                    workspace={workspace}
                    onChoose={onChoose}
                    disabled={generalPreferences.disabledDiscovery}
                    update={(disabledDiscovery) =>
                      updateGeneral({ disabledDiscovery })
                    }
                    disabledItems={generalPreferences.disabledExtensions}
                    updateItems={(disabledExtensions) =>
                      updateGeneral({ disabledExtensions })
                    }
                  />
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
                      <ReleaseList t={t} />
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
