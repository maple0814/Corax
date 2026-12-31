import { useState, useEffect } from "react";
import { Button } from "@base-ui/react/button";
import {
  channelKinds,
  type ChannelKind,
  type ProviderSettings,
} from "@corax/protocol";
import type { LocalizedView } from "../../app/workbench.js";
import { Editor } from "./Editor.js";

import { useChannels, type ChannelApi } from "./use-channels.js";
import "./channels.css";
import { names } from "./ChannelMark.js";
type Props = LocalizedView & {
  api?: ChannelApi;
  providers?: ProviderSettings;
  searchHit?: { target?: string };
};
export function ChannelPanel(props: Props) {
  const { t, api, searchHit } = props;
  const channel = useChannels(api);
  const [kind, select] = useState<ChannelKind>("feishu");

  const { data, run, busy, clear, cancel } = channel;
  const entry = data?.entries.find((e) => e.config.kind === kind);
  useEffect(() => {
    const match = channelKinds.find((k) => names[k] === searchHit?.target);
    if (match) {
      cancel();
      clear();
      select(match);
    }
  }, [searchHit, cancel, clear]);

  return (
    <section id="channels" className="settings-section-panel channels">
      <div
        className="channel-platforms"
        role="group"
        aria-label={t("channelPick")}
      >
        {channelKinds.map((k) => {
          return (
            <div key={k} id={"pref-" + names[k]}>
              <Button
                type="button"
                disabled={busy}
                aria-pressed={k === kind}
                onClick={() => {
                  if (kind !== k) {
                    cancel();
                    clear();
                    select(k);
                  }
                }}
              >
                {t(names[k])}
              </Button>
            </div>
          );
        })}
      </div>
      {!api ? (
        <p role="alert">{t("providerOffline")}</p>
      ) : !data ? (
        <p role="status">{t("providerLoading")}</p>
      ) : null}
      {data?.pending && (
        <div className="settings-row channel-maintenance">
          <p>{t("channel_cleanup")}</p>
          <Button
            type="button"
            className="field-control"
            disabled={busy}
            onClick={() =>
              void run(
                { type: "channel.manage", action: "cleanup" },
                "providerCleaned",
              )
            }
          >
            {t("providerCleanup")}
          </Button>
        </div>
      )}
      {data && (
        <Editor
          {...props}
          key={kind}
          kind={kind}
          entry={entry}
          channel={channel}
        />
      )}
      {channel.error && !data && (
        <div className="channel-line channel-feedback" role="alert">
          {t(channel.error)}
          <Button
            type="button"
            className="field-control"
            disabled={busy}
            onClick={() => {
              clear();
              void run({ type: "channel.manage", action: "list" });
            }}
          >
            {t("providerReload")}
          </Button>
        </div>
      )}
    </section>
  );
}
