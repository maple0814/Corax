import { useEffect, useRef, type ReactElement } from "react";
import type { Preferences, Theme } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = Preferences & { open: boolean; onClose: () => void };
export function PreferencesDialog({
  t,
  language,
  toggleLanguage,
  theme,
  setTheme,
  open,
  onClose,
}: Props): ReactElement | null {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);
  if (!open) return null;
  const themes: [Theme, string][] = [
    ["system", t("system")],
    ["light", t("light")],
    ["dark", t("dark")],
  ];
  return (
    <dialog
      ref={dialog}
      className="preferences-dialog"
      onCancel={onClose}
      onClose={onClose}
    >
      <div className="dialog-heading">
        <div>
          <span className="title-kicker">Corax</span>
          <h2>{t("settings")}</h2>
        </div>
        <button
          type="button"
          className="dialog-close"
          onClick={onClose}
          aria-label={t("close")}
        >
          <Icon name="close" size={17} />
        </button>
      </div>
      <div className="dialog-section">
        <label>{t("language")}</label>
        <button
          type="button"
          className="dialog-setting-row"
          onClick={toggleLanguage}
        >
          <span>{language === "zh-CN" ? "中文" : "English"}</span>
          <Icon name="right" size={15} />
        </button>
      </div>
      <div className="dialog-section">
        <label>{t("appearance")}</label>
        <div className="theme-options">
          {themes.map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={`theme-option ${theme === value ? "is-selected" : ""}`}
              onClick={() => setTheme(value)}
              aria-pressed={theme === value}
            >
              <span className={`theme-swatch theme-${value}`} />
              <span>{label}</span>
              {theme === value && <span className="theme-check">✓</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="dialog-note">
        <Icon name="shield" size={15} />
        <span>{t("permissionDetail")}</span>
      </div>
    </dialog>
  );
}
