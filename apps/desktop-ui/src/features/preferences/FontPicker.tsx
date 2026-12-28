import { useMemo, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Combobox } from "@base-ui/react/combobox";
import { CheckboxControl } from "../../components/ui/CheckboxControl.js";
import type { Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { useSystemFonts } from "./FontProvider.js";
import {
  fontStack,
  groupFonts,
  installed,
  isLocalFont,
  type LocalFont,
  type SystemFont,
} from "./font-catalog.js";
import "./font-picker.css";

type Props<T> = Localized & {
  label: string;
  code?: boolean;
  fallback: T;
  value: T | LocalFont;
  onChange: (value: T | LocalFont) => void;
};
export function FontPicker<T extends "system" | "inherit">({
  label,
  code,
  t,
  fallback,
  value,
  onChange,
}: Props<T>) {
  const {
    catalog: { status, rows },
    load,
  } = useSystemFonts();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(80);
  const [fixed, setFixed] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const selectedFont = installed(value, rows);
  const incompatible = !!selectedFont && !code && selectedFont.monospace;
  const font = incompatible ? undefined : selectedFont;
  const missing = isLocalFont(value) && !font && status === "ready";
  const name =
    font?.family ??
    t(fallback === "inherit" ? "followInterface" : "systemFont");
  const { suggestions, local } = useMemo(
    () => groupFonts(rows, query, fixed, code ? "code" : "prose"),
    [rows, query, fixed, code],
  );
  function entry(name: string, row?: SystemFont) {
    const family = row && fontStack(row, code);
    const alias =
      row?.aliases.find((a) =>
        a.toLowerCase().includes(query.trim().toLowerCase()),
      ) ?? row?.aliases[0];
    const id = row ? "local:" + row.family : "missing:" + name;
    return (
      <Combobox.Item
        className="ui-option font-entry"
        key={id}
        value={id}
        data-value={id}
        disabled={!row}
      >
        <span>
          <span style={{ fontFamily: family }}>{name}</span>
          {alias && alias !== name && <small>{alias}</small>}
        </span>
        {row ? (
          <span
            className="font-sample"
            aria-hidden="true"
            style={{ fontFamily: family }}
          >
            {t("fontSample")}
          </span>
        ) : (
          <small>{t("fontNotInstalled")}</small>
        )}
      </Combobox.Item>
    );
  }
  return (
    <>
      <Combobox.Root<string>
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setQuery("");
            setLimit(80);
            setFixed(!!code && font?.monospace !== false);
          }
        }}
        value={font ? value : null}
        onValueChange={(id) => {
          if (isLocalFont(id) && installed(id, rows)) onChange(id);
        }}
        filter={null}
        autoHighlight
        inputValue={query}
        onInputValueChange={(text) => {
          setQuery(text);
          setLimit(80);
        }}
      >
        <Combobox.Trigger
          className="ui-select font-trigger"
          aria-label={label + " · " + name}
          title={name}
        >
          <span style={{ fontFamily: font && fontStack(font, code) }}>
            {name}
          </span>
          <Icon name="chevron" size={14} />
        </Combobox.Trigger>
        <Combobox.Portal>
          <Combobox.Positioner
            align="end"
            sideOffset={4}
            className="ui-positioner"
          >
            <Combobox.Popup
              className="ui-popup font-popup"
              initialFocus={search}
            >
              <div className="font-find">
                <Icon name="search" size={15} />
                <Combobox.Input
                  ref={search}
                  type="search"
                  aria-label={t("fontSearch")}
                  placeholder={t("fontSearch")}
                />
              </div>
              <div className="font-tools">
                {code && (
                  <label>
                    <CheckboxControl
                      checked={fixed}
                      onCheckedChange={(next) => {
                        setFixed(next);
                        setLimit(80);
                      }}
                    />
                    {t("fontFixed")}
                  </label>
                )}
                <Button
                  disabled={status === "loading"}
                  onClick={() => load(true)}
                >
                  {t("fontRefresh")}
                </Button>
              </div>
              <Combobox.List
                className="ui-options font-list"
                aria-label={label}
              >
                {status === "ready" && suggestions.length > 0 && (
                  <Combobox.Group>
                    <Combobox.GroupLabel className="font-group">
                      {t("fontRecommended")}
                    </Combobox.GroupLabel>
                    {suggestions.map(({ name, row }) => entry(name, row))}
                  </Combobox.Group>
                )}
                {local.length > 0 && (
                  <Combobox.Group>
                    <Combobox.GroupLabel className="font-group">
                      {t("fontInstalled")} · {local.length}
                    </Combobox.GroupLabel>
                    {local.slice(0, limit).map((row) => entry(row.family, row))}
                  </Combobox.Group>
                )}
              </Combobox.List>
              {status !== "ready" && (
                <div className="font-group" role="status">
                  {t(status === "failed" ? "fontUnavailable" : "fontLoading")}
                </div>
              )}
              {status === "ready" && !suggestions.length && !local.length && (
                <div className="font-group" role="status">
                  {t("fontNoResults")}
                </div>
              )}
              {local.length > limit && (
                <Button
                  className="font-more"
                  onClick={() => setLimit((n) => n + 80)}
                >
                  {t("fontMore")}
                </Button>
              )}
              {value !== fallback && (
                <Button
                  className="font-reset"
                  onClick={() => {
                    onChange(fallback);
                    setOpen(false);
                  }}
                >
                  {t(fallback === "inherit" ? "followInterface" : "fontReset")}
                </Button>
              )}
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
      {missing && (
        <small className="font-missing" role="status">
          {value.slice(6)} ·{" "}
          {t(incompatible ? "fontRoleFallback" : "fontMissing")}
        </small>
      )}
    </>
  );
}
