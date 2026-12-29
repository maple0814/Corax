import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { Form } from "@base-ui/react/form";
import { useRef, useState, type FormEvent } from "react";
import {
  isProviderCommand,
  type ProviderCommand,
  type ProviderInfo,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";

export type Editor = "new" | ProviderInfo;
export function ProviderForm({
  t,
  editor,
  busy,
  onSave,
  onClose,
  onProbe,
  probeBusy,
  probeError,
  probeSuccess,
  modal = false,
}: Localized & {
  editor: Editor;
  busy: boolean;
  modal?: boolean;
  onSave: (cmd: ProviderCommand) => void;
  onClose: () => void;
  onProbe?: (cmd: Extract<ProviderCommand, { action: "probe" }>) => void;
  probeBusy?: boolean;
  probeError?: TranslationKey;
  probeSuccess?: "test" | "models";
}) {
  const current = editor === "new" ? undefined : editor;
  const formRef = useRef<HTMLFormElement>(null);
  const [invalid, setInvalid] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const input = form.querySelector<HTMLInputElement>("[name=key]")!;
    const data = new FormData(form);
    const cmd: ProviderCommand = {
      type: "provider.manage",
      action: "save",
      ...(current ? { id: current.id } : {}),
      name: String(data.get("name")).trim(),
      baseUrl: String(data.get("baseUrl")).trim(),
      key: input.value.trim(),
    };
    const valid = isProviderCommand(cmd);
    setInvalid(!valid);
    if (!valid) return;
    input.value = "";
    onSave(cmd);
  };
  const probe = (mode: "test" | "models", button: HTMLButtonElement) => {
    if (!onProbe || probeBusy) return;
    const form = formRef.current ?? button.form;
    if (!form) {
      setInvalid(true);
      return;
    }
    const data = new FormData(form);
    const cmd: ProviderCommand = {
      type: "provider.manage",
      action: "probe",
      mode,
      baseUrl: String(data.get("baseUrl")).trim(),
      key: String(data.get("key")).trim(),
    };
    if (isProviderCommand(cmd)) {
      setInvalid(false);
      onProbe(cmd);
    } else setInvalid(true);
  };
  return (
    <Form
      ref={formRef}
      noValidate={false}
      className={`provider-form${modal ? " provider-form-modal" : ""}`}
      autoComplete="off"
      onSubmit={submit}
    >
      <label>
        {t("providerName")}
        <Input
          name="name"
          autoFocus
          required
          maxLength={28}
          placeholder={t("providerExample")}
          defaultValue={current?.name}
        />
      </label>
      <label>
        {t("providerUrl")}
        <Input
          name="baseUrl"
          required
          maxLength={512}
          type="url"
          placeholder="https://api.openai.com/v1"
          spellCheck={false}
          defaultValue={current?.baseUrl}
        />
      </label>
      <label>
        {t("providerKey")}
        <Input
          name="key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          required={!current}
          maxLength={1024}
          placeholder={current ? t("providerKeep") : undefined}
        />
      </label>
      <p>{t("providerKeyHint")}</p>
      {(invalid || probeError || probeSuccess) && (
        <div className="provider-form-feedback" aria-live="polite">
          {invalid && <p role="alert">{t("provider_invalid")}</p>}
          {probeError && <p role="alert">{t(probeError)}</p>}
          {probeSuccess && (
            <p role="status">
              {t(
                probeSuccess === "models"
                  ? "providerModelsLoaded"
                  : "providerConnectionSuccess",
              )}
            </p>
          )}
        </div>
      )}
      <div className="provider-form-footer">
        {onProbe && (
          <div className="provider-probe-actions">
            <Button
              className="provider-secondary"
              type="button"
              disabled={busy || probeBusy}
              onClick={(event) => probe("test", event.currentTarget)}
            >
              {t(probeBusy ? "providerTesting" : "providerTestConnection")}
            </Button>
            <Button
              className="provider-secondary"
              type="button"
              disabled={busy || probeBusy}
              onClick={(event) => probe("models", event.currentTarget)}
            >
              {t(probeBusy ? "providerLoadingModels" : "providerGetModels")}
            </Button>
          </div>
        )}
        <div className="provider-submit-actions">
          <Button type="button" className="provider-quiet" onClick={onClose}>
            {t("providerCancel")}
          </Button>
          <Button type="submit" className="provider-primary">
            {t(
              busy
                ? "providerSaving"
                : current
                  ? "providerSaveChanges"
                  : "providerSave",
            )}
          </Button>
        </div>
      </div>
    </Form>
  );
}
