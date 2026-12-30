import { Button } from "@base-ui/react/button";
import { QRCodeSVG } from "qrcode.react";
import {
  isLarkKind,
  type ChannelEntry,
  type ChannelKind,
} from "@corax/protocol";
import type { LocalizedView } from "../../app/workbench.js";
import { Switch } from "../preferences/Controls.js";
import { ChannelMark, names } from "./ChannelMark.js";
import type { ChannelController, ChannelEditor } from "./use-channel-editor.js";
const stateLabels = {
  offline: "channelOffline",
  online: "channelOnline",
  connecting: "channelConnecting",
  retrying: "channelRetrying",
  failed: "channelFailed",
} as const;

export function Connection({
  t,
  language,
  kind,
  entry,
  channel,
  editor,
}: LocalizedView & {
  kind: ChannelKind;
  entry?: ChannelEntry;
  channel: ChannelController;
  editor: ChannelEditor;
}) {
  const { busy, challenge, begin, cancel, run } = channel;
  const {
    toggle,
    confirm,
    setConfirm,
    draft: { config, secret },
  } = editor;
  const name = t(names[kind]);
  const enabled = config.enabled;
  const canPair = enabled && isLarkKind(kind) && !entry && !secret;
  const state = entry?.config.enabled ? entry.state : undefined;
  const manage = (action: "remove" | "restart") =>
    entry &&
    void run(
      { type: "channel.manage", action, kind, expected: entry.id },
      action === "remove" ? "channelCleared" : undefined,
    );
  return (
    <>
      <div className="channel-row channel-identity">
        <ChannelMark kind={kind} />
        <div className="channel-description">
          <strong>{t("channelBot").replace("{channel}", name)}</strong>
          <p>
            {state ? (
              <>
                <span
                  aria-hidden="true"
                  className={"channel-status-dot " + state}
                />
                {t(stateLabels[state])}
                {entry?.lastMessage &&
                  " · " +
                    t("channelLast").replace(
                      "{time}",
                      new Date(entry.lastMessage).toLocaleString(language),
                    )}
              </>
            ) : !enabled ? (
              t(entry ? "channelOffline" : "channelIntro")
            ) : canPair ? (
              t(challenge ? "channelWaiting" : "channelScanHint")
            ) : (
              t(entry ? "channelReady" : "channelSetup")
            )}
          </p>
        </div>
        {canPair && !challenge && (
          <Button
            type="button"
            className="field-control channel-primary channel-pair-action"
            disabled={busy}
            onClick={() => void begin(kind)}
          >
            {t(busy ? "channelWorking" : "channelBind")}
          </Button>
        )}
        {state && state !== "online" && (
          <Button
            type="button"
            className="field-control channel-restart"
            disabled={busy}
            onClick={() => manage("restart")}
          >
            {t("channelReconnect")}
          </Button>
        )}
        <Switch
          label={t("channelEnableFirst").replace("{channel}", name)}
          checked={enabled}
          disabled={busy}
          onChange={toggle}
        />
      </div>
      {enabled && entry?.error && (
        <p role="alert" className="channel-row">
          {t(entry.error)}
        </p>
      )}
      {canPair && challenge && (
        <div className="channel-row channel-qr-layout">
          <QRCodeSVG
            value={`${kind === "feishu" ? "https://open.feishu.cn" : "https://open.larksuite.com"}/page/cli?user_code=${encodeURIComponent(challenge.code)}`}
            size={164}
            marginSize={3}
            title={t("channelScanLabel")}
          />

          <div>
            <strong>{t("channelScanLabel")}</strong>
            <p>{t("channelScan").replace("{channel}", name)}</p>
            <Button type="button" className="field-control" onClick={cancel}>
              {t("channelCancel")}
            </Button>
          </div>
        </div>
      )}
      {enabled && entry && (
        <div className="channel-row channel-bound">
          <div className="channel-description">
            <strong>
              {t(
                kind === "dingtalk"
                  ? "channelClientId"
                  : kind === "telegram"
                    ? "channelToken"
                    : "channelAppId",
              )}
            </strong>
            <p>{entry.config.appId || t("channelStored")}</p>
          </div>
          <div className="channel-line">
            <Button
              type="button"
              disabled={busy}
              className="field-control danger-control"
              onClick={() => (confirm ? manage("remove") : setConfirm(true))}
            >
              {t(confirm ? "channelConfirm" : "channelRemoved")}
            </Button>
            {confirm && (
              <Button
                type="button"
                className="field-control"
                onClick={() => setConfirm(false)}
              >
                {t("providerCancel")}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
