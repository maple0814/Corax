import type { ChannelKind } from "@corax/protocol";
export const names = {
  feishu: "channelFeishu",
  lark: "channelLark",
  dingtalk: "channelDing",
  telegram: "channelTelegram",
} as const;

export function ChannelMark({ kind: k }: { kind: ChannelKind }) {
  return (
    <span className={"channel-mark " + k} aria-hidden="true">
      <svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor">
        {k === "telegram" ? (
          <path d="M2.7 10.9 20.5 4c1.2-.5 1.8.1 1.5 1.6l-3 14.1c-.2 1.1-1 1.4-1.9.7l-6-4.4c-.7-.5-.6-1 .1-1.7l6.3-6.1c.5-.5.2-.7-.3-.4l-8.8 5.6c-.5.3-1 .4-1.5.2L2.7 12.3c-1.2-.4-1.2-1 0-1.4Z" />
        ) : k === "dingtalk" ? (
          <path d="M3 3.2 19.8 7c.9.2 1.3 1.1.8 2l-3.2 5.5 2.9-.4L11 23l1.8-6-3.5.5-2-3.3 7.4-.9-9-2.2-1.3-3 10.9 1.6L4 6.8Z" />
        ) : (
          <>
            <path d="M1 8.5 11.3 12l5.2-8.5L23 5.3l-4 1.3-3.5 8.1c-1.6 3.9-6.2 5.3-9.1 3.2l5.2-2.8C6 15.3 2.8 12.6 1 8.5Z" />
            <path opacity=".65" d="m4 3.2 8.6 5.4-1.9 2.5L7 9.8Z" />
          </>
        )}
      </svg>
    </span>
  );
}
