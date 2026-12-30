import { useEffect, useCallback, useRef, useState } from "react";
import {
  isChannelError,
  type ChannelCommand,
  type ChannelResult,
  type CoraxCommandResultEnvelope,
  type LarkKind,
} from "@corax/protocol";
import type { TranslationKey } from "../../i18n/index.js";
export type ChannelApi = (
  cmd: ChannelCommand,
) => Promise<CoraxCommandResultEnvelope>;
export function useChannels(api?: ChannelApi) {
  const [data, setData] = useState<ChannelResult>();
  const [error, setError] = useState<TranslationKey>();
  const [notice, setNotice] = useState<TranslationKey>();
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<ChannelResult["challenge"]>();
  const generation = useRef(0);
  const active = useRef<{ kind: LarkKind; attempt: string } | undefined>(
    undefined,
  );
  const listing = useRef(false);
  const pending = useRef(false);
  const clear = useCallback(() => {
    setError(undefined);
    setNotice(undefined);
  }, []);
  const cancel = useCallback(() => {
    const pair = active.current;
    active.current = undefined;
    setChallenge(undefined);
    if (pair && api)
      void api({ type: "channel.manage", action: "cancel", ...pair }).catch(
        () => {},
      );
  }, [api]);
  const run = useCallback(
    async (cmd: ChannelCommand, success?: TranslationKey) => {
      if (!api) return;
      const background = cmd.action === "list" || cmd.action === "poll";
      if (pending.current || (cmd.action === "list" && listing.current)) return;
      if (cmd.action === "list") listing.current = true;
      const version = ++generation.current;
      if (!background) {
        pending.current = true;
        setBusy(true);
        clear();
      }
      const current = () =>
        version === generation.current &&
        (!("attempt" in cmd) || active.current?.attempt === cmd.attempt);
      try {
        const result = await api(cmd);
        if (!current()) return;
        if (!result.ok || !result.channels) {
          setError(
            isChannelError(result.error?.code)
              ? result.error.code
              : "channel_unknown",
          );
          if ("attempt" in cmd) cancel();
          return;
        }
        if (cmd.action === "list")
          setError((prev) =>
            prev === "channel_unknown" || prev === "channel_storage"
              ? undefined
              : prev,
          );
        const next = result.channels;
        setData({ ...next, challenge: undefined, users: undefined });
        if (cmd.action === "poll") {
          if (next.challenge) setChallenge(next.challenge);
          else {
            active.current = undefined;
            setChallenge(undefined);
            setNotice("channelPaired");
          }
        }
        if (success) setNotice(success);
        return next;
      } catch {
        if (current()) {
          if ("attempt" in cmd) cancel();
          setError("channel_unknown");
        }
      } finally {
        if (cmd.action === "list") listing.current = false;
        if (!background && version === generation.current) {
          pending.current = false;
          setBusy(false);
        }
      }
    },
    [api, cancel, clear],
  );
  useEffect(() => {
    setBusy(false);
    void run({ type: "channel.manage", action: "list" });
    const timer = window.setInterval(() => {
      if (!pending.current && !active.current)
        void run({ type: "channel.manage", action: "list" });
    }, 4500);
    return () => {
      listing.current = false;
      generation.current++;
      pending.current = false;
      window.clearInterval(timer);
      cancel();
    };
  }, [run, cancel]);
  useEffect(() => {
    const pair = active.current;
    if (!pair || !challenge) return;
    const timer = window.setTimeout(
      () => void run({ type: "channel.manage", action: "poll", ...pair }),
      challenge.interval * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [challenge, run]);
  const begin = async (kind: LarkKind) => {
    const pair = { kind, attempt: crypto.randomUUID() };
    active.current = pair;
    if (
      (await run({ type: "channel.manage", action: "begin", ...pair })) &&
      active.current === pair
    )
      await run({ type: "channel.manage", action: "poll", ...pair });
  };
  return {
    data,
    busy,
    notice,
    error,
    clear,
    run,
    setError,
    setNotice,
    begin,
    challenge,
    cancel,
  };
}
