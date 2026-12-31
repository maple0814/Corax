// Exercise the running desktop shell independently of native model streaming.
type Wait = (step: string, ready: () => unknown) => Promise<void>;
const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector);
const press = (target: EventTarget, key: string, ctrlKey = false) =>
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      ctrlKey,
      bubbles: true,
      cancelable: true,
    }),
  );

export async function verifySettingsWindow(wait: Wait, width: number) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("settings_fixture_scope");
  await wait("settings_width", () => innerWidth === width);
  const composer = document.querySelector<HTMLTextAreaElement>(
    ".composer-surface textarea",
  )!;
  const draft = `settings draft ${width}`;
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(composer, draft);
  composer.dispatchEvent(new Event("input", { bubbles: true }));
  await wait("settings_draft", () => find(".send-button[type=submit]:enabled"));
  press(window, ",", true);
  await wait("settings_general", () => find("#general .language-option"));
  const input = document.querySelector<HTMLInputElement>(
    ".settings-search input",
  )!;
  const compact = find(".search-compact")!;
  const search = async (query: string, selector: string) => {
    if (width < 768) compact.click();
    else input.focus();
    await wait("settings_search_focus", () => document.activeElement === input);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("settings_result", () => find(selector));
  };
  const checkWidth = (section: string) => {
    for (const el of document.querySelectorAll<HTMLElement>(
      ".settings-toolbar, .settings-section-list, .settings-scroll, .settings-content, .settings-row",
    )) {
      if (el.scrollWidth > el.clientWidth + 2)
        throw Error(`settings_overflow_${section}_${width}`);
    }
  };
  checkWidth("general");
  await search("字号", 'a[href="#pref-codeSize"]');
  press(input, "Escape");
  await wait(
    "settings_dismiss",
    () =>
      !input.value &&
      document.activeElement === (width < 768 ? compact : input),
  );
  await search("Quiet hours", 'a[href="#pref-noticeHours"]');
  press(input, "Enter");
  await wait("settings_disabled_notices", () =>
    find('#pref-desktopNotices [aria-checked="false"]'),
  );
  await wait(
    "settings_notices_focus",
    () =>
      document.activeElement === find('#pref-desktopNotices [role="switch"]'),
  );
  checkWidth("notifications");
  for (let i = 0; i < 2; i++) {
    await search("Lark", 'a[href="#pref-channelLark"]');
    press(input, "Enter");
    await wait("settings_lark", () =>
      find('#pref-channelLark [aria-pressed="true"]'),
    );
    if (i === 0) {
      find("#pref-channelFeishu button")!.click();
      await wait("settings_feishu", () =>
        find('#pref-channelFeishu [aria-pressed="true"]'),
      );
    }
  }
  const channel =
    '#channels [data-kind="lark"] .channel-identity [role=switch]';
  await wait("settings_channel_ready", () => find(channel));
  if (find(".channel-manual-trigger"))
    throw Error("settings_premature_credentials");
  find(channel)!.click();
  await wait("settings_manual", () => find(".channel-manual-trigger"));
  find(".channel-manual-trigger")!.click();
  await wait(
    "settings_credentials",
    () => find("#lark-channel-app")?.offsetWidth,
  );
  if (
    document.querySelectorAll("dialog[open]").length !== 1 ||
    find(".ui-backdrop")
  )
    throw Error("settings_extra_backdrop");
  find(".channel-modal-close")!.click();
  await wait(
    "settings_credentials_closed",
    () => !find(".channel-credential-dialog"),
  );
  await search("模型菜单显示", 'a[href="#pref-modelDisplaySettings"]');
  press(input, "Enter");
  await wait(
    "settings_models",
    () => document.activeElement === find("#pref-searchModels"),
  );
  checkWidth("studio");
  await search("显示已结束的实例", 'a[href="#pref-showEndedAgents"]');
  press(input, "Enter");
  const monitorSwitch = '#pref-showEndedAgents [role="switch"]';
  await wait(
    "settings_monitor",
    () => document.activeElement === find(monitorSwitch),
  );
  const initial = find(monitorSwitch)!.getAttribute("aria-checked");
  find(monitorSwitch)!.click();
  await wait(
    "settings_changed",
    () => find(monitorSwitch)?.getAttribute("aria-checked") !== initial,
  );
  find('a[href="#general"]')!.click();
  await wait("settings_general_again", () => find("#general .language-option"));
  find("#general .language-option:last-child")!.click();
  await wait(
    "settings_english",
    () => document.documentElement.lang === "en-US",
  );
  find('a[href="#monitor"]')!.click();
  await wait("settings_monitor_again", () => find(monitorSwitch));
  if (find(monitorSwitch)!.getAttribute("aria-checked") === initial)
    throw Error("settings_monitor_lost");
  checkWidth("monitor");
  find(monitorSwitch)!.click();
  await wait(
    "settings_restore",
    () => find(monitorSwitch)?.getAttribute("aria-checked") === initial,
  );
  find('a[href="#general"]')!.click();
  await wait("settings_general_en", () => find("#general .language-option"));
  find("#general .language-option:first-child")!.click();
  await wait(
    "settings_chinese",
    () => document.documentElement.lang === "zh-CN",
  );
  find(".settings-back-button")!.click();
  await wait("settings_closed", () => !find(".settings-page"));
  if (
    document.querySelector<HTMLTextAreaElement>(".composer-surface textarea")
      ?.value !== draft
  )
    throw Error("settings_draft_lost");
}
