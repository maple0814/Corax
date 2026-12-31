import { useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { isLarkKind, type ChannelEntry } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { Link } from "../../components/ui/Link.js";
import { Icon } from "../../components/Icon.js";
import type { ChannelController, ChannelEditor } from "./use-channel-editor.js";
import type { Credentials } from "./channel-draft.js";
import { names } from "./ChannelMark.js";
const consoles = {
  feishu: "https://open.feishu.cn/app",
  lark: "https://open.larksuite.com/app",
  dingtalk: "https://open-dev.dingtalk.com/fe/app",
  telegram: "https://t.me/BotFather",
};

type Props = Localized & {
  editor: ChannelEditor;
  channel: ChannelController;
  entry?: ChannelEntry;
};
function Fields({
  t,
  editor,
  channel,
  entry,
  value,
  onChange,
}: Props & { value: Credentials; onChange: (next: Credentials) => void }) {
  const { kind } = editor.draft.config;
  const tg = kind === "telegram";
  const ding = kind === "dingtalk";
  const help = (
    <p>
      {t(tg ? "channelHelpTg" : ding ? "channelHelpDing" : "channelHelpLark")}{" "}
      <Link href={consoles[kind]} target="_blank" rel="noreferrer noopener">
        {t(tg ? "channelBotFather" : "channelDev")}
      </Link>
    </p>
  );
  return (
    <>
      {!tg && (
        <div className="channel-row channel-field">
          <div>
            <label htmlFor={kind + "-channel-app"}>
              {t(ding ? "channelClientId" : "channelAppId")}
            </label>
            {help}
          </div>
          <Input
            id={kind + "-channel-app"}
            autoComplete="off"
            spellCheck={false}
            maxLength={128}
            disabled={channel.busy}
            value={value.appId}
            onChange={(e) =>
              onChange({ appId: e.target.value.trim(), secret: "" })
            }
          />
        </div>
      )}
      <div className="channel-row channel-field">
        <div>
          <label htmlFor={kind + "-channel-secret"}>
            {t(
              tg
                ? "channelToken"
                : ding
                  ? "channelClientSecret"
                  : "channelAppSecret",
            )}
          </label>
          {tg ? help : <p>{t("channelStore")}</p>}
        </div>
        <Input
          id={kind + "-channel-secret"}
          type="password"
          autoComplete="new-password"
          maxLength={512}
          disabled={channel.busy}
          value={value.secret}
          placeholder={
            entry?.config.appId === value.appId ? t("channelKeep") : undefined
          }
          onChange={(e) =>
            onChange({ ...value, secret: e.target.value.trim() })
          }
        />
      </div>
    </>
  );
}
function CredentialForm(props: Props) {
  const { t, editor, channel } = props;
  const { kind } = editor.draft.config;
  const [value, setValue] = useState(editor.credentials);
  return (
    <>
      <header>
        <Popover.Title>
          {t("channelCredentials").replace("{channel}", t(names[kind]))}
        </Popover.Title>
        <Popover.Close
          className="icon-button channel-modal-close"
          aria-label={t("providerCancel")}
        >
          <Icon name="close" size={17} />
        </Popover.Close>
      </header>
      <Fields
        {...props}
        value={value}
        onChange={(next) => {
          channel.clear();
          setValue(next);
        }}
      />
      {(channel.error || channel.notice) && (
        <p role={channel.error ? "alert" : "status"}>
          {t(channel.error ?? channel.notice!)}
        </p>
      )}
      <div className="channel-line">
        <Button
          type="button"
          className="field-control"
          disabled={channel.busy}
          onClick={() => void editor.submit("test", value)}
        >
          {t("channelTest")}
        </Button>
        <Button
          type="button"
          className="field-control channel-primary"
          disabled={channel.busy}
          onClick={() => void editor.submit("apply", value)}
        >
          {t("channelApply")}
        </Button>
      </div>
    </>
  );
}
export function ChannelCredentials(props: Props) {
  const { t, editor, channel, entry } = props;
  const { kind, appId } = editor.draft.config;
  const container = useRef<HTMLDivElement>(null);
  if (!isLarkKind(kind))
    return (
      <>
        <Fields {...props} value={editor.credentials} onChange={editor.edit} />
        <div className="channel-row channel-tools">
          {kind === "telegram" && !entry?.config.enabled && (
            <Button
              type="button"
              className="field-control"
              disabled={channel.busy}
              onClick={() => void editor.submit("detect")}
            >
              {t("channelDetect")}
            </Button>
          )}
          <Button
            type="button"
            className="field-control"
            disabled={channel.busy}
            onClick={() => void editor.submit("test")}
          >
            {t("channelTest")}
          </Button>
        </div>
      </>
    );
  return (
    <div className="channel-row channel-manual" ref={container}>
      <Popover.Root
        open={editor.manualOpen}
        onOpenChange={(open) => {
          channel.clear();
          editor.setManualOpen(open);
        }}
      >
        <Popover.Trigger
          className="channel-manual-trigger"
          disabled={channel.busy}
        >
          {t(entry || appId ? "channelEdit" : "channelManual")}
          <Icon name="right" size={14} />
        </Popover.Trigger>
        {appId && editor.credentials.secret && <small>{appId}</small>}
        {editor.manualOpen && (
          <Popover.Portal container={container}>
            <Popover.Positioner
              className="ui-positioner"
              sideOffset={6}
              align="start"
              collisionPadding={8}
              collisionAvoidance={{ side: "shift", align: "shift" }}
              collisionBoundary={
                container.current?.closest(".settings-scroll") ?? undefined
              }
            >
              <Popover.Popup className="channel-credential-dialog">
                <CredentialForm {...props} />
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        )}
      </Popover.Root>
    </div>
  );
}
