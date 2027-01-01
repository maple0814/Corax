import { Link } from "./ui/Link.js";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useRef, useState, useEffect, useLayoutEffect } from "react";
import type { Localized, SettingsSection } from "../app/workbench.js";
import { useUpdates } from "../features/updates/Updates.js";
import { releaseStatus } from "../features/updates/version.js";
import { Icon, BrandMark } from "./Icon.js";
import { composingKey } from "../features/preferences/keyboard.js";
import {
  sections,
  settingsResults,
  type SettingsHit,
} from "../features/preferences/settings-catalog.js";

export function SettingsNavigation({
  t,
  active,
  onSelect,
  available,
  workspace,
}: Localized & {
  active: SettingsSection;
  onSelect: (hit: SettingsHit, fromSearch: boolean) => void;
  available: { memory: boolean };
  workspace?: string;
}) {
  const { items: releases } = useUpdates();
  const hasUpdates = Object.entries(releases).some(
    ([id, v]) => id !== "corax" && releaseStatus(v) === "refreshNew",
  );
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  const compact = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.key !== "/" ||
        e.defaultPrevented ||
        composingKey(e) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        !(e.target instanceof HTMLElement) ||
        !nav.current?.closest(".settings-page")?.contains(e.target) ||
        e.target.closest("input,textarea,[role=combobox],[contenteditable]")
      )
        return;
      e.preventDefault();
      if (compact.current?.getClientRects().length) setExpanded(true);
      else input.current?.focus();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const searching = !!query.trim();
  const groups = settingsResults(query, available);
  const results = groups.flatMap((group) => group.items);
  const selected = Math.min(cursor, results.length - 1);
  const clear = () => {
    setCursor(0);
    setQuery("");
    setExpanded(false);
  };
  const dismiss = () => {
    clear();
    if (expanded && window.matchMedia("(max-width: 767px)").matches)
      restoreFocus.current = true;
    else input.current?.focus();
  };
  useLayoutEffect(() => {
    if (expanded) input.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      compact.current?.focus();
    }
  }, [expanded]);
  useLayoutEffect(() => {
    nav.current
      ?.querySelector(
        searching ? '[aria-selected="true"]' : '[aria-current="page"]',
      )
      ?.scrollIntoView({ block: "nearest" });
  }, [active, searching, selected, query]);
  const choose = (hit: SettingsHit) => {
    clear();
    onSelect(hit, searching || expanded);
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
          dismiss();
          return;
        }
        if (e.target === input.current && searching) {
          if (!results.length) return;
          if (e.key === "Enter") {
            e.preventDefault();
            choose(results[selected]);
            return;
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setCursor(
              (selected + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                results.length,
            );
          }
          return;
        }
        const links = Array.from(nav.current?.querySelectorAll("a") ?? []);
        if (!links.length) return;
        const i = links.findIndex((link) => link === e.target);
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
      <div className="settings-brand" data-tauri-drag-region="">
        <BrandMark /> Corax
      </div>
      <div className="settings-search-bar">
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
        <div className="settings-search">
          <Icon name="search" size={16} />
          <Input
            type="text"
            ref={input}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={searching && !!results.length}
            aria-controls={searching ? "settings-results" : undefined}
            aria-activedescendant={
              searching && selected >= 0
                ? `settings-result-${selected}`
                : undefined
            }
            placeholder={t("searchSettings")}
            aria-label={t("searchSettings")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
          />
          {query || expanded ? (
            <Button
              type="button"
              aria-label={t(query ? "settingsClear" : "close")}
              onClick={dismiss}
            >
              <Icon name="close" size={14} />
            </Button>
          ) : (
            <kbd>/</kbd>
          )}
        </div>
      </div>
      <nav
        ref={nav}
        className="settings-section-list"
        aria-label={t("settings")}
      >
        {searching ? (
          <>
            <div
              id="settings-results"
              role="listbox"
              aria-label={t("settingsResultGroup")}
            >
              {results.map((hit, index) => {
                const { id, target } = hit;
                const section = sections[id];
                const label = t(target ?? section.title);
                return (
                  <Link
                    key={`${id}-${target ?? ""}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={selected === index}
                    id={`settings-result-${index}`}
                    className="settings-section-link settings-result"
                    href={target ? `#pref-${target}` : `#${id}`}
                    title={label}
                    onClick={(e) => {
                      e.preventDefault();
                      choose(hit);
                    }}
                  >
                    <Icon name={section.icon} size={16} />
                    <span>
                      {label}
                      {target && <small>{t(section.title)}</small>}
                    </span>
                  </Link>
                );
              })}
            </div>
            {!results.length && <p role="status">{t("settingsNone")}</p>}
          </>
        ) : (
          groups.map(({ heading, items, hidden }) => (
            <div
              className="settings-group"
              key={heading}
              role="group"
              aria-label={t(heading)}
            >
              {!hidden && (
                <strong>
                  {t(heading)}
                  {heading === "workspaceTools" && (
                    <span title={workspace}>{workspace}</span>
                  )}
                </strong>
              )}
              {items.map(({ id }) => {
                const section = sections[id];
                const label = t(section.title);
                return (
                  <Link
                    key={id}
                    className={`settings-section-link ${active === id ? "is-selected" : ""}`}
                    href={`#${id}`}
                    title={label}
                    aria-label={label}
                    aria-current={active === id ? "page" : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      choose({ id });
                    }}
                  >
                    <Icon name={section.icon} size={16} />
                    <span>{label}</span>
                    {id === "agents" && hasUpdates && (
                      <i className="update-dot" title={t("refreshNew")} />
                    )}
                  </Link>
                );
              })}
            </div>
          ))
        )}
      </nav>
    </aside>
  );
}
