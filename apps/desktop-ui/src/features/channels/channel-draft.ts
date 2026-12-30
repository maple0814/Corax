import {
  channelId,
  emptyChannel,
  isChannelConfig,
  validChannelSecret,
  type ChannelConfig,
  type ChannelEntry,
  type ChannelKind,
} from "@corax/protocol";
export type IdDrafts = Record<"users" | "groups" | "noMention", string>;
export type Credentials = { appId: string; secret: string };
export type Draft = {
  config: ChannelConfig;
  secret: string;
  ids: IdDrafts;
  detected?: string[];
};
export function createDraft(kind: ChannelKind, entry?: ChannelEntry): Draft {
  return {
    config: entry?.config ?? emptyChannel(kind),
    secret: "",
    ids: { users: "", groups: "", noMention: "" },
  };
}
// Pairing stores only the bot identity. Keep this editor's explicit model and access choices.
export function pairedDraft(draft: Draft, entry: ChannelEntry): Draft {
  const config = {
    ...draft.config,
    appId: entry.config.appId,
    users: [...new Set([...draft.config.users, ...entry.config.users])],
  };
  return { ...draft, config, secret: "" };
}
export function credentialError(
  config: ChannelConfig,
  { appId, secret }: Credentials,
  entry?: ChannelEntry,
) {
  if (
    !isChannelConfig({ ...config, appId, enabled: false }) ||
    (secret
      ? !validChannelSecret(config.kind, secret)
      : !entry || entry.config.appId !== appId)
  )
    return config.kind === "telegram" ? "channelBadToken" : "channelBadSecret";
}
export function collectIds(config: ChannelConfig, ids: IdDrafts) {
  const next = { ...config };
  for (const field of ["users", "groups", "noMention"] as const) {
    const value = ids[field].trim();
    if (!value || (!config.restricted && field !== "noMention")) continue;
    const merged = [...new Set([...config[field], ...value.split(/[,，\s]+/)])];
    if (
      merged.length > 50 ||
      merged.some((id) => !channelId(config.kind, field !== "users", id))
    )
      return;
    next[field] = merged;
  }
  return next;
}
