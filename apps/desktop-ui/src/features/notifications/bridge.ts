import { Channel, invoke } from "@tauri-apps/api/core";
import type { Language } from "../../i18n/index.js";
import type { Category } from "./policy.js";
export type NoticePort = {
  show: (
    category: Category,
    language: Language,
    click: () => void,
  ) => () => void;
};
export async function permission(request: boolean) {
  try {
    const status = await invoke<unknown>("notice_permission", { request });
    return status === "granted" || status === "denied" ? status : "unavailable";
  } catch {
    return "unavailable";
  }
}
export const desktopNotices: NoticePort = {
  show(category, language, click) {
    const id = crypto.randomUUID();
    const channel = new Channel<unknown>();
    let active = true;
    channel.onmessage = (data) => {
      if (active && data === id) click();
    };
    const posted = invoke("notice_show", {
      id,
      category,
      language,
      channel,
    }).catch(() => undefined);
    return () => {
      active = false;
      void posted
        .then(() => invoke("notice_cancel", { id }))
        .catch(() => undefined);
    };
  },
};
