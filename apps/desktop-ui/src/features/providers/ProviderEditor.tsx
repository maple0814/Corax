import { Button } from "@base-ui/react/button";
import { useState, type RefObject } from "react";
import type { StationSource } from "@corax/protocol";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import { ProviderForm, type Editor } from "./ProviderForm.js";
import { ModelChecks } from "./ModelChecks.js";
import type { ProviderProps, RunProvider } from "./provider-view.js";

export function ProviderEditor({
  t,
  editor,
  close,
  returnTo,
  run,
  providerError,
  providerBusy,
  providers,
  source,
}: ProviderProps & {
  source?: StationSource;
  editor: Editor;
  returnTo: RefObject<HTMLButtonElement | null>;
  close: () => void;
  run: RunProvider;
}) {
  const [saved, setSaved] = useState<string>();
  const provider = providers?.providers.find((p) =>
    saved ? p.name === saved : editor !== "new" && p.id === editor.id,
  );
  const title = t(provider ? "providerEditTitle" : "providerAdd");
  const [dirty, setDirty] = useState(false);
  return (
    <Modal
      open
      label={title}
      className="provider-modal relay-modal"
      onDismiss={close}
      finalFocus={returnTo}
    >
      <header className="provider-modal-header">
        <div>
          <h2>{title}</h2>
          <p>
            {source && !saved
              ? t("routeCredentials")
              : (provider?.name ?? t("providerGenericHint"))}
          </p>
        </div>
        <Button
          type="button"
          className="provider-modal-close"
          aria-label={t("close")}
          onClick={close}
        >
          <Icon name="close" />
        </Button>
      </header>
      <div className="provider-modal-layout">
        <ProviderForm
          key={provider?.id ?? "new"}
          editor={provider ?? "new"}
          source={saved ? undefined : source}
          names={providers?.providers
            .filter((p) => p.id !== provider?.id)
            .map((p) => p.name)}
          t={t}
          busy={!!providerBusy}
          onClose={close}
          onSave={async (cmd) => {
            if (cmd.action === "save" && (await run(cmd, "providerSaved"))) {
              setSaved(cmd.name);
              setDirty(false);
            }
          }}
          onCredentialsChange={() => setDirty(true)}
          saveError={providerError}
        />
        <aside className="provider-modal-models">
          {provider?.routing && !dirty && (!source || saved) ? (
            <ModelChecks
              key={provider.id}
              provider={provider}
              run={run}
              t={t}
              done={close}
              busy={!!providerBusy}
            />
          ) : (
            <div className="provider-preview-empty">
              <Icon name="layers" size={24} />
              <p>{t("routeLoader")}</p>
            </div>
          )}
        </aside>
      </div>
    </Modal>
  );
}
