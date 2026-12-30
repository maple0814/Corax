import { Button } from "@base-ui/react/button";
import { useState, type RefObject } from "react";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import { ProviderForm, type Editor } from "./ProviderForm.js";
import { ModelCount, ProviderModels } from "./ProviderModels.js";
import type {
  ProviderProps,
  RunProvider,
  ProbeState,
} from "./provider-view.js";

export function ProviderEditor({
  t,
  editor,
  close,
  returnTo,
  run,
  providerError,
  providerBusy,
  probeProvider,
}: ProviderProps & {
  editor: Editor;
  returnTo: RefObject<HTMLButtonElement | null>;
  close: () => void;
  run: RunProvider;
}) {
  const [models, setModels] = useState<string[]>([]);
  const [probe, setProbe] = useState<ProbeState>({ state: "idle" });
  const [failed, setFailed] = useState(false);
  const adding = editor === "new";
  const title = t(adding ? "providerAdd" : "providerEditTitle");
  const busy = !!providerBusy || probe.state === "pending";
  const reset = () => {
    setModels([]);
    setProbe({ state: "idle" });
    setFailed(false);
  };
  return (
    <Modal
      open
      label={title}
      className={"provider-modal" + (adding ? "" : " provider-edit-modal")}
      onDismiss={close}
      finalFocus={returnTo}
    >
      <header className="provider-modal-header">
        <div>
          <h2>{title}</h2>
          <p>{adding ? t("providerGenericHint") : editor.name}</p>
        </div>
        <Button
          className="provider-modal-close"
          type="button"
          aria-label={t("close")}
          onClick={close}
        >
          <Icon name="close" />
        </Button>
      </header>
      <div className="provider-modal-layout">
        <ProviderForm
          t={t}
          editor={editor}
          busy={busy}
          onClose={close}
          onSave={async (cmd) => {
            reset();
            if (await run(cmd, "providerSaved")) close();
            else setFailed(true);
          }}
          onCredentialsChange={reset}
          saveError={failed ? (providerError ?? "providerUnknown") : undefined}
          probe={probe}
          onProbe={
            adding && probeProvider
              ? async (cmd) => {
                  if (busy) return;
                  setFailed(false);
                  setProbe({ state: "pending", mode: cmd.mode });
                  if (cmd.mode === "models") setModels([]);
                  try {
                    const result = await probeProvider(cmd);
                    if (result.ok) {
                      if (cmd.mode === "models") setModels(result.probe.models);
                      setProbe({ state: "success", mode: cmd.mode });
                    } else setProbe({ state: "error", error: result.error });
                  } catch {
                    setProbe({ state: "error", error: "providerUnknown" });
                  }
                }
              : undefined
          }
        />
        {adding && (
          <aside className="provider-modal-models">
            <div className="provider-preview-heading">
              <h3>{t("providerPreviewTitle")}</h3>
              {!!models.length && <ModelCount count={models.length} t={t} />}
            </div>
            {models.length ? (
              <ProviderModels t={t} models={models} />
            ) : (
              <div className="provider-preview-empty">
                <Icon name="layers" size={24} />
                <p>
                  {t(
                    probe.state === "pending" && probe.mode === "models"
                      ? "providerLoadingModels"
                      : "providerPreviewEmpty",
                  )}
                </p>
              </div>
            )}
          </aside>
        )}
      </div>
    </Modal>
  );
}
