import { Button } from "@base-ui/react/button";
import { Fieldset } from "@base-ui/react/fieldset";
import {
  isLarkKind,
  type ChannelKind,
  type ChannelEntry,
  type ProviderSettings,
} from "@corax/protocol";
import type { LocalizedView } from "../../app/workbench.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { Switch } from "../preferences/Controls.js";
import { AccessRules } from "./AccessRules.js";
import { ChannelCredentials } from "./Credentials.js";
import { Connection } from "./Connection.js";
import {
  useChannelEditor,
  type ChannelController,
} from "./use-channel-editor.js";
export function Editor({
  t,
  kind,
  entry,
  providers,
  channel,
  language,
}: LocalizedView & {
  kind: ChannelKind;
  entry?: ChannelEntry;
  providers?: ProviderSettings;
  channel: ChannelController;
}) {
  const editor = useChannelEditor(kind, channel, entry, providers);
  const {
    draft: { config, ids: drafts, detected },
    models,
    available,
    update,
    setDrafts,
    changed,
    manualOpen,
  } = editor;
  const { busy, challenge, error, notice } = channel;
  const expanded = config.enabled && !challenge;
  return (
    <div className="channel-editor" data-kind={kind}>
      <div className="setting-card channel-bot-card">
        <Connection {...{ t, kind, entry, language, channel, editor }} />
        {expanded && (
          <>
            <ChannelCredentials {...{ t, entry, channel, editor }} />
            <div className="channel-row channel-field">
              <div>
                <label htmlFor={kind + "-channel-model"}>
                  {t("channelModel")}
                </label>
                <p>{t(models.length ? "channelNotice" : "channelMissing")}</p>
              </div>
              <Dropdown
                disabled={busy || !models.length}
                id={kind + "-channel-model"}
                label={t("channelModel")}
                value={config.model}
                options={[
                  { value: "", label: t("channelChoose") },
                  ...(!available && config.model
                    ? [
                        {
                          value: config.model,
                          label: t("channel_model"),
                          disabled: true,
                        },
                      ]
                    : []),
                  ...models,
                ]}
                onChange={(model) => update({ model })}
              />
            </div>
            {isLarkKind(kind) && (
              <div className="channel-row">
                <strong>{t("channelThread")}</strong>
                <Switch
                  label={t("channelThread")}
                  checked={config.threaded}
                  disabled={busy}
                  onChange={(threaded) => update({ threaded })}
                />
              </div>
            )}
          </>
        )}
      </div>
      {expanded && (
        <Fieldset.Root disabled={busy}>
          <AccessRules
            {...{ t, entry, config, update, detected, drafts, setDrafts, busy }}
          />
          <div className="channel-actions channel-line">
            {changed && <small>{t("channelUnsaved")}</small>}
            <Button
              type="button"
              className="field-control channel-primary channel-save"
              disabled={busy || !changed}
              onClick={() => void editor.submit("save")}
            >
              {t(
                busy
                  ? "channelWorking"
                  : editor.credentialsOnly
                    ? "channelSaveOnly"
                    : "channelSave",
              )}
            </Button>
          </div>
        </Fieldset.Root>
      )}
      {!manualOpen && (error || notice) && (
        <p className="channel-feedback" role={error ? "alert" : "status"}>
          {t(error ?? notice!)}
        </p>
      )}
    </div>
  );
}
