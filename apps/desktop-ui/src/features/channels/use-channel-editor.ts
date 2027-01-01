import { useState } from "react";
import {
  providerTargets,
  type ChannelKind,
  type ChannelEntry,
  type ChannelConfig,
  type ProviderSettings,
} from "@corax/protocol";
import {
  createDraft,
  pairedDraft,
  credentialError,
  collectIds,
  type Credentials,
} from "./channel-draft.js";
import type { useChannels } from "./use-channels.js";
export type ChannelController = ReturnType<typeof useChannels>;
export function useChannelEditor(
  kind: ChannelKind,
  channel: ChannelController,
  entry?: ChannelEntry,
  providers?: ProviderSettings,
) {
  const { busy, challenge, run, clear, setError, setNotice, cancel } = channel;
  const expected = entry?.id ?? "";
  const [source, setSource] = useState(entry);
  const [draft, setDraft] = useState(() => createDraft(kind, entry));
  const [confirm, setConfirm] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  // Status polling returns new objects. Reset drafts only on a change of binding or disable receipt.
  if (
    source?.id !== entry?.id ||
    source?.config.enabled !== entry?.config.enabled
  ) {
    setSource(entry);
    setDraft(
      !source &&
        entry &&
        channel.data?.action === "poll" &&
        draft.config.enabled
        ? pairedDraft(draft, entry)
        : createDraft(kind, entry),
    );
    setManualOpen(false);
    setConfirm(false);
  }
  const { config, ids, secret } = draft;
  const changed =
    Object.values(ids).some(Boolean) ||
    !!secret ||
    JSON.stringify(config) !==
      JSON.stringify(entry?.config ?? createDraft(kind).config);
  const update = (change: Partial<ChannelConfig>) => {
    clear();
    setConfirm(false);
    setDraft((prev) => ({ ...prev, config: { ...prev.config, ...change } }));
  };
  const toggle = (enabled: boolean) => {
    if (busy) return;
    clear();
    setConfirm(false);
    setManualOpen(false);
    if (enabled) {
      update({ enabled });
      return;
    }
    cancel();
    if (entry?.config.enabled) {
      void run({ type: "channel.manage", action: "disable", kind, expected });
      return;
    }
    setDraft(createDraft(kind, entry));
  };
  const models =
    providers?.providers.flatMap((p) =>
      providerTargets(p).map(({ model: m, ref }) => ({
        value: ref,
        label: `${p.name} · ${m}`,
      })),
    ) ?? [];
  const available = models.some((m) => m.value === config.model);
  const credentialsOnly = !entry?.config.enabled && !config.model;

  const credentials = { appId: config.appId, secret };
  const edit = ({ appId, secret }: Credentials) => {
    clear();
    setConfirm(false);
    setDraft((prev) => ({
      ...prev,
      config: { ...prev.config, appId },
      secret,
      detected: undefined,
    }));
  };
  const submit = async (
    action: "test" | "save" | "detect" | "apply",
    input = credentials,
  ) => {
    if (challenge || busy) return;
    clear();
    const error = credentialError(config, input, entry);
    if (error) {
      setError(error);
      return;
    }
    if (action === "apply") {
      edit(input);
      setManualOpen(false);
      return;
    }
    if (action === "detect") {
      const result = await run({
        type: "channel.manage",
        action,
        kind: "telegram",
        expected,
        secret: input.secret,
      });
      setDraft((prev) => ({ ...prev, detected: result?.users }));
      if (result?.users?.length === 0) setNotice("channelNone");
      return;
    }
    const value =
      action === "save"
        ? collectIds(config, ids)
        : { ...config, appId: input.appId, enabled: false };
    if (!value) return setError("channelBadId");
    if (credentialsOnly) value.enabled = false;
    if (value.enabled && !available) return setError("channel_model");
    await run(
      {
        type: "channel.manage",
        action,
        secret: input.secret,
        config: value,
        expected,
      },
      action === "test"
        ? "channelVerified"
        : credentialsOnly
          ? "channelCredentialsSaved"
          : "channelSaved",
    );
  };
  return {
    draft,
    credentials,
    edit,
    submit,
    models,
    available,
    credentialsOnly,
    changed,
    update,
    toggle,
    manualOpen,
    setManualOpen,
    confirm,
    setConfirm,
    setDrafts: (ids: typeof draft.ids) => {
      clear();
      setDraft((prev) => ({ ...prev, ids }));
    },
  };
}
export type ChannelEditor = ReturnType<typeof useChannelEditor>;
