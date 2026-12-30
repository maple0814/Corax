import { useState } from "react";
import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import {
  channelId,
  isLarkKind,
  type ChannelConfig,
  type ChannelEntry,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { Switch } from "../preferences/Controls.js";
import { Icon } from "../../components/Icon.js";
import { composingKey } from "../preferences/keyboard.js";
type Props = Localized & {
  busy: boolean;
  config: ChannelConfig;
  update: (changes: Partial<ChannelConfig>) => void;
  entry?: ChannelEntry;
  detected?: string[];
  drafts: { users: string; groups: string; noMention: string };
  setDrafts: (drafts: Props["drafts"]) => void;
};
function Ids({
  t,
  config,
  update,
  field,
  drafts,
  setDrafts,
  suggest = [],
}: Props & { field: "users" | "groups" | "noMention"; suggest?: string[] }) {
  const draft = drafts[field];
  const setDraft = (next: string) => setDrafts({ ...drafts, [field]: next });
  const [invalid, setInvalid] = useState(false);
  const { kind } = config;
  const group = field !== "users";
  const values = config[field];
  const label = t(
    field === "users"
      ? "channelUsers"
      : field === "groups"
        ? "channelGroups"
        : "channelNoMention",
  );
  const hint =
    kind === "telegram"
      ? group
        ? "channelGroupNumber"
        : "channelNumeric"
      : kind === "dingtalk"
        ? group
          ? "channelConversation"
          : "channelStaff"
        : group
          ? "channelChatId"
          : "channelOpenId";
  const add = (value: string) => {
    const ids = value.trim().split(/[,，\s]+/);
    const next = [...new Set([...values, ...ids])];
    if (
      next.length === values.length ||
      next.length > 50 ||
      ids.some((id) => !channelId(kind, group, id))
    ) {
      setInvalid(true);
      return;
    }
    update({ [field]: next });
    setDraft("");
    setInvalid(false);
  };
  const suggestions = suggest.filter((id) => !values.includes(id));
  return (
    <div className="channel-row channel-field">
      <div>
        <label htmlFor={kind + "-channel-" + field}>{label}</label>
        {field === "noMention" && <p>{t("channelMentionHint")}</p>}
      </div>
      <div className="channel-id-control">
        <div className="channel-line">
          <Input
            id={kind + "-channel-" + field}
            placeholder={t(hint)}
            value={draft}
            maxLength={1024}
            aria-invalid={invalid}
            onChange={(e) => {
              setDraft(e.target.value);
              setInvalid(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !composingKey(e.nativeEvent)) {
                e.preventDefault();
                add(draft);
              }
            }}
          />
          <Button
            type="button"
            className="field-control"
            disabled={!draft.trim()}
            onClick={() => add(draft)}
          >
            {t("channelAdd")}
          </Button>
        </div>
        {invalid && <p role="alert">{t("channelBadId")}</p>}
        <div className="channel-pills">
          {values.map((id) => (
            <Button
              type="button"
              key={id}
              aria-label={t("channelRemoveId").replace("{id}", id)}
              onClick={() =>
                update({ [field]: values.filter((item) => item !== id) })
              }
            >
              {id}
              <Icon name="close" size={12} />
            </Button>
          ))}
        </div>
        {!!suggestions.length && (
          <>
            <p>{t("channelDetected")}</p>
            <div className="channel-pills">
              {suggestions.map((id) => (
                <Button type="button" key={id} onClick={() => add(id)}>
                  <Icon name="addCircle" size={13} />
                  {id}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
export function AccessRules(props: Props) {
  const { t, config, update, entry, detected } = props;
  return (
    <>
      <h2>{t("channelAccess")}</h2>
      <div className="setting-card channel-access">
        <div className="channel-row">
          <div>
            <strong>{t("channelLimit")}</strong>
            <p>
              {t(config.restricted ? "channelRestricted" : "channelPublic")}
            </p>
          </div>
          <Switch
            label={t("channelLimit")}
            checked={config.restricted}
            disabled={props.busy}
            onChange={(restricted) => update({ restricted })}
          />
        </div>
        {config.restricted && (
          <>
            <Ids
              {...props}
              field="users"
              suggest={[
                ...new Set([
                  ...(detected ?? []),
                  ...(entry?.blockedUsers ?? []),
                ]),
              ]}
            />
            <Ids {...props} field="groups" suggest={entry?.blockedGroups} />
          </>
        )}
        {isLarkKind(config.kind) && <Ids {...props} field="noMention" />}
      </div>
    </>
  );
}
