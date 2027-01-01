import { ManagedProfiles } from "./ManagedProfiles.js";
import { Button } from "@base-ui/react/button";
import { Fieldset } from "@base-ui/react/fieldset";
import { useRef, useState } from "react";
import type { TranslationKey } from "../../i18n/index.js";
import { Icon } from "../../components/Icon.js";
import { DefaultAgentPicker } from "./DefaultAgentPicker.js";
import { RolePicker } from "./RolePicker.js";
import type { Editor } from "./ProviderForm.js";
import { useUpdates } from "../updates/Updates.js";
import {
  AgentConnectionCatalog,
  type CatalogSelection,
} from "./AgentConnectionCatalog.js";
import { ApiConnections } from "./ApiConnections.js";
import { ProviderEditor } from "./ProviderEditor.js";
import { importedStation } from "./StationSources.js";
import { LocalDiscovery } from "./LocalDiscovery.js";
import type { ProviderProps, RunProvider } from "./provider-view.js";
import "./providers.css";
export type { ProviderProps } from "./provider-view.js";

type Navigation = {
  section: "agents" | "providers" | "roles";
  navigate?: (section: "providers") => void;
  selection?: CatalogSelection;
  draftModelId?: string;
  select?: (s: CatalogSelection) => void;
};
export function ProviderPanel(props: ProviderProps & Navigation) {
  const { t, providers, manageProvider, providerError } = props;
  const busy = !!props.providerBusy;
  const [notice, setNotice] = useState<TranslationKey>();
  const run: RunProvider = async (cmd, success) => {
    if (!manageProvider || (busy && cmd.action !== "cancel-check"))
      return false;
    setNotice(undefined);
    const ok = await manageProvider(cmd);
    if (ok) setNotice(success);
    return ok;
  };
  const status = providerError ? (
    <p role="alert">{t(providerError)}</p>
  ) : notice ? (
    <p role="status">{t(notice)}</p>
  ) : null;
  if (props.section !== "roles")
    return <Connections {...props} run={run} notice={notice} />;
  return (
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
          change={(main, nativeModel) =>
            void run(
              {
                type: "provider.manage",
                action: "main",
                main,
                ...(nativeModel ? { nativeModel } : {}),
              },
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
        <ManagedProfiles
          key={providers?.managed?.revision ?? 0}
          {...props}
          run={run}
        />
        {status}
      </Fieldset.Root>
    </section>
  );
}

function Connections(
  props: ProviderProps &
    Navigation & { run: RunProvider; notice?: TranslationKey },
) {
  const {
    t,
    providers,
    manageProvider,
    providerDiscovery,
    providerError,
    providerBusy: busy,
    notice,
    run,
  } = props;
  const { checking, scan } = useUpdates();
  const agents = props.section === "agents";
  const [fallback, setFallback] = useState<CatalogSelection>({});
  const selection = props.selection ?? fallback;
  const select = props.select ?? setFallback;
  const trigger = useRef<HTMLButtonElement>(null);
  const discoverButton = useRef<HTMLButtonElement>(null);
  const [source, setSource] =
    useState<import("@corax/protocol").StationSource>();
  const [editor, setEditor] = useState<Editor>();
  const [previewRequested, setPreviewRequested] = useState(false);
  const discovery = previewRequested ? providerDiscovery : undefined;
  const local =
    providers?.localProviders ?? (providers?.local ? [providers.local] : []);
  const locked = !manageProvider || !providers || !!busy || providers.pending;
  return (
    <section
      id={props.section}
      className="settings-section-panel provider-panel"
      aria-busy={busy}
    >
      <div className="provider-toolbar">
        <div className="provider-actions">
          {agents && (
            <Button id="pref-refreshRescan" disabled={checking} onClick={scan}>
              <Icon name="reconnect" size={14} />
              {t(checking ? "refreshChecking" : "refreshRescan")}
            </Button>
          )}
          {!agents && props.openSetup && (
            <Button
              type="button"
              disabled={locked || props.agentAuthLocked}
              onClick={props.openSetup}
            >
              {t("setupOpen")}
            </Button>
          )}
          <Button
            type="button"
            disabled={locked}
            id="pref-providerDiscoverLocal"
            ref={discoverButton}
            onClick={async () => {
              const ok = await run({
                type: "provider.manage",
                action: "discover-local",
              });
              setPreviewRequested(ok);
            }}
          >
            <Icon name="computer" size={16} />
            {t("providerDiscoverLocal")}
          </Button>
          {!agents && (
            <Button
              className="provider-add provider-primary"
              id="pref-providerAdd"
              type="button"
              disabled={locked}
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setEditor("new");
              }}
            >
              <Icon name="plus" size={16} />
              {t("providerAdd")}
            </Button>
          )}
        </div>
      </div>
      {!manageProvider ? (
        <p role="status">{t("providerOffline")}</p>
      ) : providers?.pending ? (
        <div className="provider-feedback">
          <p role="alert">{t("provider_cleanup")}</p>
          <Button
            type="button"
            disabled={busy}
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
      ) : providerError ? (
        <div className="provider-feedback">
          <p role="alert">{t(providerError)}</p>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void run({ type: "provider.manage", action: "list" })
            }
          >
            {t("providerReload")}
          </Button>
        </div>
      ) : !providers || busy ? (
        <p role="status">
          {t(providers ? "providerWorking" : "providerLoading")}
        </p>
      ) : notice ? (
        <p role="status">{t(notice)}</p>
      ) : null}
      {agents && (
        <AgentConnectionCatalog
          {...props}
          selection={selection}
          select={select}
          openStation={(station) => {
            select({ ...selection, station });
            props.navigate?.("providers");
          }}
          local={local}
        />
      )}
      {!agents && providers && (
        <ApiConnections
          draftModelId={props.draftModelId}
          selected={selection.station}
          select={(station) => select({ ...selection, station })}
          t={t}
          settings={providers}
          disabled={locked}
          run={run}
          edit={(item, button) => {
            trigger.current = button;
            setEditor(item);
          }}
        />
      )}
      {editor && manageProvider && !providers?.pending && (
        <ProviderEditor
          {...props}
          returnTo={trigger}
          editor={editor}
          run={run}
          source={source}
          close={() => {
            setEditor(undefined);
            setSource(undefined);
          }}
        />
      )}
      {discovery && !editor && (
        <LocalDiscovery
          key={discovery.discoveryId}
          t={t}
          discovery={discovery}
          settings={providers}
          choose={(item) => {
            trigger.current = discoverButton.current;
            setSource(item);
            setEditor(importedStation(providers, item) ?? "new");
            setPreviewRequested(false);
          }}
          disabled={locked}
          error={providerError}
          returnTo={discoverButton}
          close={() => setPreviewRequested(false)}
          run={run}
        />
      )}
    </section>
  );
}
