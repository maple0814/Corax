import { Link } from "./ui/Link.js";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useRef, useState, useEffect, useLayoutEffect } from "react";
import type { Localized, SettingsSection } from "../app/workbench.js";
import type { TranslationKey } from "../i18n/index.js";
import { Icon } from "./Icon.js";
import { monitorFields } from "../features/preferences/MonitorSettingsPanel.js";
import { composingKey } from "../features/preferences/keyboard.js";

export const sections = {
  project: ["projectInfo", "panel"],
  general: ["general", "sliders"],
  monitor: ["monitorSettings", "activity"],
  appearance: ["appearance", "palette"],
  keybindings: ["keybindings", "keyboard"],
  storage: ["storageTitle", "computer"],
  providers: ["providerTitle", "robot"],
  channels: ["channelsTitle", "chat"],
  orchestration: ["agentPolicy", "layers"],
  roles: ["roleTitle", "layers"],
  memory: ["memoryTitle", "clock"],
  extensions: ["extensionTitle", "compose"],
  history: ["localHistory", "folder"],
  about: ["aboutApp", "info"],
} as const;
const groups = [
  [
    "appSettings",
    ["general", "appearance", "monitor", "keybindings", "storage"],
  ],
  [
    "corax",
    ["providers", "channels", "orchestration", "roles", "extensions", "memory"],
  ],
  ["workspaceTools", ["project", "history"]],
  ["aboutApp", ["about"]],
] as const;
const targets: Partial<Record<SettingsSection, TranslationKey[]>> = {
  channels: ["channelFeishu", "channelLark", "channelDing", "channelTelegram"],
  monitor: [...monitorFields],
  storage: ["storageLocations", "storageClear"],
  general: [
    "language",
    "timeFormat",
    "sessionSort",
    "showCompleted",
    "sendShortcut",
    "confirmStop",
  ],
  appearance: [
    "colorScheme",
    "accentPalette",
    "contrast",
    "glassOpacity",
    "chatWidth",
    "effortDisplay",
    "reduceMotion",
    "panelDuration",
    "interfaceFont",
    "interfaceSize",
    "inputFont",
    "inputSize",
    "codeFont",
    "codeSize",
    "chatTextSize",
    "codeWrap",
  ],
};
export function SettingsNavigation({
  t,
  active,
  onSelect,
  connected,
}: Localized & {
  active: SettingsSection;
  onSelect: (next: SettingsSection, target?: TranslationKey) => void;
  connected: boolean;
}) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const compact = useRef<HTMLButtonElement>(null);
  const restoreSearch = useRef(false);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key !== "/" ||
        e.defaultPrevented ||
        composingKey(e) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof HTMLElement &&
          e.target.matches("input,textarea,[role=combobox],[contenteditable]"))
      )
        return;
      e.preventDefault();
      setExpanded(true);
      input.current?.focus();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useLayoutEffect(() => {
    if (expanded) input.current?.focus();
    else if (restoreSearch.current) {
      restoreSearch.current = false;
      if (compact.current?.getClientRects().length) compact.current.focus();
      else input.current?.focus();
    }
  }, [expanded]);
  const term = query.trim().toLowerCase();
  const match = (key: TranslationKey) => t(key).toLowerCase().includes(term);
  const result = groups
    .map(([heading, items]) => ({
      heading,
      items: items.flatMap((id) => {
        if (!connected && (id === "extensions" || id === "memory")) return [];
        const matches: (TranslationKey | undefined)[] = term
          ? (targets[id]?.filter(match) ?? [])
          : [];
        if (match(sections[id][0])) matches.unshift(undefined);
        return matches.map((target) => ({ id, target }));
      }),
    }))
    .filter((group) => group.items.length);
  const clear = () => {
    setQuery("");
    setExpanded(false);
  };
  const dismissSearch = () => {
    if (expanded) restoreSearch.current = true;
    else input.current?.focus();
    clear();
  };
  return (
    <aside
      className={`settings-navigation ${expanded ? "search-expanded" : ""}`}
      aria-label={t("settings")}
      onKeyDown={(e) => {
        if (e.defaultPrevented || composingKey(e.nativeEvent)) return;
        if (e.key === "Escape" && (query || expanded)) {
          e.preventDefault();
          e.stopPropagation();
          dismissSearch();
          return;
        }
        const links = Array.from(nav.current?.querySelectorAll("a") ?? []);
        if (!links.length) return;
        const i = links.findIndex((link) => link === e.target);
        if (i === -1 && e.key === "Enter" && e.target === input.current) {
          e.preventDefault();
          links[0]?.click();
          return;
        }
        if (i === -1 && e.target !== input.current) return;
        const next =
          e.key === "ArrowDown"
            ? (i + 1) % links.length
            : e.key === "ArrowUp"
              ? i <= 0
                ? links.length - 1
                : i - 1
              : i >= 0 && e.key === "Home"
                ? 0
                : i >= 0 && e.key === "End"
                  ? links.length - 1
                  : undefined;
        if (next !== undefined) {
          e.preventDefault();
          links[next]?.focus();
        }
      }}
    >
      <Button
        type="button"
        ref={compact}
        className="icon-button search-compact"
        aria-label={t("searchSettings")}
        title={t("searchSettings")}
        onClick={() => setExpanded(true)}
      >
        <Icon name="search" />
      </Button>
      <label className="settings-search">
        <Icon name="search" size={16} />
        <Input
          type="text"
          ref={input}
          placeholder={t("searchSettings")}
          aria-label={t("searchSettings")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query || expanded ? (
          <Button type="button" aria-label={t("close")} onClick={dismissSearch}>
            <Icon name="close" size={14} />
          </Button>
        ) : (
          <kbd>/</kbd>
        )}
      </label>
      <nav
        ref={nav}
        className="settings-section-list"
        aria-label={t("settings")}
      >
        {result.map(({ heading, items }) => (
          <div className="settings-group" key={heading}>
            {heading !== "aboutApp" && <strong>{t(heading)}</strong>}
            {items.map(({ id, target }) => (
              <Link
                key={target ?? id}
                className={`settings-section-link ${!target && active === id ? "is-selected" : ""}`}
                href={target ? `#pref-${target}` : `#${id}`}
                title={t(target ?? sections[id][0])}
                aria-label={t(target ?? sections[id][0])}
                aria-current={!target && active === id ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  clear();
                  onSelect(id, target);
                }}
              >
                <Icon name={sections[id][1]} size={16} />
                <span>{t(target ?? sections[id][0])}</span>
              </Link>
            ))}
          </div>
        ))}
        {!result.length && <p>{t("settingsNone")}</p>}
      </nav>
    </aside>
  );
}
