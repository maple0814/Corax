import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { Form } from "@base-ui/react/form";
import { useRef, useState, type FormEvent } from "react";
import {
  isProviderCommand,
  type ProviderCommand,
  type ProviderInfo,
  type StationSource,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";

import { Dropdown } from "../../components/ui/Dropdown.js";
import { AgentMark } from "../../components/AgentMark.js";
import { presets, transportLabel, type Preset } from "./transports.js";
export type Editor = "new" | ProviderInfo;
export function ProviderForm({
  t,
  editor,
  source,
  names,
  busy,
  onSave,
  onClose,
  saveError,
  onCredentialsChange,
}: Localized & {
  editor: Editor;
  source?: StationSource;
  names?: string[];
  busy: boolean;
  onCredentialsChange: () => void;
  onSave: (cmd: ProviderCommand) => void;
  onClose: () => void;
  saveError?: TranslationKey;
}) {
  const current = editor === "new" ? undefined : editor;
  const [preset, select] = useState<Preset>(
    current?.transport ??
      (source?.agent === "claude-code"
        ? "anthropic"
        : source?.agent === "gemini"
          ? "gemini"
          : "compatible"),
  );
  const protocol = preset === "compatible" ? {} : { transport: preset };
  const formRef = useRef<HTMLFormElement>(null);
  const [duplicate, setDuplicate] = useState(false);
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
      ...protocol,
      ...(source && String(data.get("baseUrl")).trim() === source.baseUrl
        ? { source }
        : {}),
      ...(current ? { id: current.id } : {}),
      name: String(data.get("name")).trim(),
      baseUrl: String(data.get("baseUrl")).trim(),
      key: input.value.trim(),
    };
    if (names?.some((name) => name.toLowerCase() === cmd.name.toLowerCase())) {
      setDuplicate(true);
      return;
    }
    const valid = isProviderCommand(cmd);
    setInvalid(!valid);
    if (!valid) return;
    input.value = "";
    onSave(cmd);
  };
  return (
    <Form
      ref={formRef}
      noValidate={false}
      className="provider-form"
      onInput={(e) => {
        setInvalid(false);
        setDuplicate(false);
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
            preset === "anthropic"
              ? "transportClaudeHint"
              : preset === "xai"
                ? "transportGrokHint"
                : "transportApiHint",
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
          defaultValue={current?.name ?? source?.name}
          aria-invalid={duplicate}
        />
        {duplicate && <span role="alert">{t("provider_duplicate")}</span>}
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
          defaultValue={source?.baseUrl ?? current?.baseUrl}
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
          required={
            !current ||
            (source && source.baseUrl !== current.baseUrl) ||
            preset !== (current.transport ?? "compatible")
          }
          maxLength={1024}
          placeholder={current ? t("providerKeep") : undefined}
        />
      </label>
      <p>{t("providerKeyHint")}</p>
      {(invalid || saveError) && (
        <div className="provider-form-feedback" aria-live="polite">
          {invalid && <p role="alert">{t("provider_invalid")}</p>}
          {saveError && <p role="alert">{t(saveError)}</p>}
        </div>
      )}
      <div className="provider-form-footer">
        <div className="provider-submit-actions">
          <Button type="button" className="provider-quiet" onClick={onClose}>
            {t("providerCancel")}
          </Button>
          <Button disabled={busy} type="submit" className="provider-primary">
            {t(
              busy
                ? "providerSaving"
                : current
                  ? "providerSaveChanges"
                  : "routeNew",
            )}
          </Button>
        </div>
      </div>
    </Form>
  );
}
