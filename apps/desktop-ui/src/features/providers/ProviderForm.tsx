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

import { Dropdown } from "../../components/ui/Dropdown.js";
import { AgentMark } from "../../components/AgentMark.js";
import { presets, transportLabel, type Preset } from "./transports.js";
import type { ProbeState } from "./provider-view.js";
export type Editor = "new" | ProviderInfo;
export function ProviderForm({
  t,
  editor,
  guided = false,
  busy,
  onSave,
  onClose,
  onProbe,
  probe: probeState,
  saveError,
  onCredentialsChange,
}: Localized & {
  editor: Editor;
  guided?: boolean;
  busy: boolean;
  onCredentialsChange: () => void;
  onSave: (cmd: ProviderCommand) => void;
  onClose: () => void;
  onProbe?: (cmd: Extract<ProviderCommand, { action: "probe" }>) => void;
  probe: ProbeState;
  saveError?: TranslationKey;
}) {
  const probeBusy =
    probeState.state === "pending" ? probeState.mode : undefined;
  const probeError =
    probeState.state === "error" ? probeState.error : undefined;
  const probeSuccess =
    probeState.state === "success" ? probeState.mode : undefined;
  const current = editor === "new" ? undefined : editor;
  const [preset, select] = useState<Preset>(current?.transport ?? "compatible");
  const protocol = preset === "compatible" ? {} : { transport: preset };
  const formRef = useRef<HTMLFormElement>(null);
  const [invalid, setInvalid] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || (guided && probeSuccess !== "models")) return;
    const form = event.currentTarget;
    const input = form.querySelector<HTMLInputElement>("[name=key]")!;
    const data = new FormData(form);
    const cmd: ProviderCommand = {
      type: "provider.manage",
      action: "save",
      ...protocol,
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
    if (!onProbe || busy) return;
    const form = formRef.current ?? button.form;
    if (!form) {
      setInvalid(true);
      return;
    }
    const data = new FormData(form);
    const cmd: ProviderCommand = {
      type: "provider.manage",
      action: "probe",
      ...protocol,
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
      className="provider-form"
      onInput={(e) => {
        setInvalid(false);
        if (!(e.target instanceof HTMLInputElement) || e.target.name === "name")
          return;
        if (e.target.name === "baseUrl")
          e.currentTarget.querySelector<HTMLInputElement>("[name=key]")!.value =
            "";
        onCredentialsChange();
      }}
      autoComplete="off"
      onSubmit={submit}
    >
      <label>
        {t("providerTransport")}
        <Dropdown<Preset>
          value={preset}
          label={t("providerTransport")}
          disabled={busy}
          options={(Object.keys(presets) as Preset[]).map((value) => ({
            value,
            label: transportLabel(t, value),
            icon: <AgentMark size={16} kind={presets[value].mark} />,
          }))}
          onChange={(next) => {
            const form = formRef.current;
            if (!form || next === preset || busy) return;
            const name = form.querySelector<HTMLInputElement>("[name=name]")!;
            const base =
              form.querySelector<HTMLInputElement>("[name=baseUrl]")!;
            form.querySelector<HTMLInputElement>("[name=key]")!.value = "";
            if (!name.value.trim() || name.value === presets[preset].name)
              name.value = presets[next].name;
            base.value = presets[next].baseUrl;
            select(next);
            setInvalid(false);
            onCredentialsChange();
          }}
        />
      </label>
      {preset !== "compatible" && (
        <p>
          {t(
            preset === "anthropic" ? "transportClaudeHint" : "transportApiHint",
          )}
        </p>
      )}
      <label>
        {t("providerName")}
        <Input
          disabled={busy}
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
          disabled={busy}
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
          disabled={busy}
          name="key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          required={!current || preset !== (current.transport ?? "compatible")}
          maxLength={1024}
          placeholder={current ? t("providerKeep") : undefined}
        />
      </label>
      <p>{t("providerKeyHint")}</p>
      {(invalid || saveError || probeError || (!guided && probeSuccess)) && (
        <div className="provider-form-feedback" aria-live="polite">
          {invalid && <p role="alert">{t("provider_invalid")}</p>}
          {saveError && <p role="alert">{t(saveError)}</p>}
          {probeError && <p role="alert">{t(probeError)}</p>}
          {!guided && probeSuccess && (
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
        {guided && !probeSuccess && onProbe && (
          <Button
            type="button"
            className="setup-primary"
            disabled={busy}
            onClick={(event) => probe("models", event.currentTarget)}
          >
            {t(probeBusy ? "providerLoadingModels" : "setupCheck")}
          </Button>
        )}
        {!guided && onProbe && (
          <div className="provider-probe-actions">
            <Button
              className="provider-secondary"
              type="button"
              disabled={busy}
              onClick={(event) => probe("test", event.currentTarget)}
            >
              {t(
                probeBusy === "test"
                  ? "providerTesting"
                  : "providerTestConnection",
              )}
            </Button>
            <Button
              className="provider-secondary"
              type="button"
              disabled={busy}
              onClick={(event) => probe("models", event.currentTarget)}
            >
              {t(
                probeBusy === "models"
                  ? "providerLoadingModels"
                  : "providerGetModels",
              )}
            </Button>
          </div>
        )}
        {guided ? (
          probeSuccess === "models" && (
            <Button type="submit" className="setup-primary" disabled={busy}>
              {t(busy ? "providerSaving" : "setupSave")}
            </Button>
          )
        ) : (
          <div className="provider-submit-actions">
            <Button type="button" className="provider-quiet" onClick={onClose}>
              {t("providerCancel")}
            </Button>
            <Button disabled={busy} type="submit" className="provider-primary">
              {t(
                busy && !probeBusy
                  ? "providerSaving"
                  : current
                    ? "providerSaveChanges"
                    : "providerSave",
              )}
            </Button>
          </div>
        )}
      </div>
    </Form>
  );
}
