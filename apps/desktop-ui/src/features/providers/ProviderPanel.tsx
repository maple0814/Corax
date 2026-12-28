import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { Form } from "@base-ui/react/form";
import { Fieldset } from "@base-ui/react/fieldset";
import { useState, type FormEvent } from "react";
import {
  isProviderCommand,
  type ProviderCommand,
  type ProviderInfo,
  type ProviderSettings,
  type ModelOption,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
import { Icon } from "../../components/Icon.js";
import { AgentMark } from "../../components/AgentMark.js";
import { DefaultAgentPicker } from "./DefaultAgentPicker.js";
import { RolePicker } from "./RolePicker.js";
import { providerLabel } from "./model-label.js";
import { markForProvider } from "./agent-identity.js";
import "./providers.css";

export type ProviderProps = Localized & {
  models?: ModelOption[];
  providers?: ProviderSettings;
  apiEnabled?: boolean;
  manageProvider?: (command: ProviderCommand) => Promise<boolean>;
  providerError?: TranslationKey;
  providerBusy?: boolean;
};

type Editor = "new" | ProviderInfo;
function ProviderForm({
  t,
  editor,
  busy,
  onSave,
  onClose,
}: Localized & {
  editor: Editor;
  busy: boolean;
  onSave: (cmd: ProviderCommand) => void;
  onClose: () => void;
}) {
  const current = editor === "new" ? undefined : editor;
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
  return (
    <Form
      noValidate={false}
      className="provider-form"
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
      {invalid && <p role="alert">{t("provider_invalid")}</p>}
      <div className="provider-actions">
        <Button type="submit" className="provider-primary">
          {t(busy ? "providerFetching" : "providerSave")}
        </Button>
        <Button type="button" onClick={onClose}>
          {t("providerCancel")}
        </Button>
      </div>
    </Form>
  );
}
export function ProviderPanel(
  props: ProviderProps & { section: "providers" | "roles" },
) {
  const { t, providers, manageProvider, providerError } = props;
  const [editor, setEditor] = useState<Editor>();
  const [removing, setRemoving] = useState<string>();
  const busy = !!props.providerBusy;
  const [notice, setNotice] = useState<TranslationKey>();
  const [roleAction, setRoleAction] = useState(false);
  const reset = () => {
    setEditor(undefined);
    setRemoving(undefined);
    setNotice(undefined);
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
          </div>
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
              {providers?.providers.map((p) => (
                <article key={p.id}>
                  <Disclosure>
                    <DisclosureTitle>
                      <AgentMark kind={markForProvider(p.name)} size={16} />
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
                    <ProviderForm
                      t={t}
                      busy={busy}
                      editor={editor}
                      onClose={reset}
                      onSave={(cmd) => void run(cmd, "providerSaved")}
                    />
                  )}
                </article>
              ))}
              {providers && !providers.pending && !editor && !removing && (
                <Button
                  className="provider-add"
                  type="button"
                  onClick={() => {
                    reset();
                    setEditor("new");
                  }}
                >
                  <Icon name="plus" size={15} />
                  {t("providerAdd")}
                </Button>
              )}
              {editor === "new" && (
                <ProviderForm
                  t={t}
                  busy={busy}
                  editor={editor}
                  onClose={reset}
                  onSave={(cmd) => void run(cmd, "providerSaved")}
                />
              )}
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
