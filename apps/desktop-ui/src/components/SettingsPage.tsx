import type { ReactElement } from "react";
import type { Preferences, Theme } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = Preferences & { onBack: () => void };

export function SettingsPage({
  t,
  language,
  setLanguage,
  theme,
  setTheme,
  onBack,
}: Props): ReactElement {
  const themes: [Theme, string][] = [
    ["system", t("system")],
    ["light", t("light")],
    ["dark", t("dark")],
  ];
  return (
    <div className="settings-page" aria-label={t("settings")}>
      <div className="settings-page-inner">
        <aside className="settings-navigation" aria-label={t("settings")}>
          <button
            className="settings-back-button"
            type="button"
            onClick={onBack}
            title={t("backToChat")}
          >
            <Icon name="left" size={15} />
            <span>{t("backToChat")}</span>
          </button>
          <div className="settings-page-heading">
            <span className="title-kicker">Corax</span>
            <h1>{t("settings")}</h1>
          </div>
          <nav className="settings-section-list" aria-label={t("settings")}>
            <a className="settings-section-link is-selected" href="#general">
              {t("general")}
            </a>
            <a className="settings-section-link" href="#appearance">
              {t("appearance")}
            </a>
          </nav>
        </aside>

        <div className="settings-content">
          <section className="settings-section-panel" id="general">
            <div className="settings-section-title">
              <span className="title-kicker">01</span>
              <div>
                <h2>{t("general")}</h2>
                <p>{t("language")}</p>
              </div>
            </div>
            <div className="settings-field">
              <span className="settings-field-label">{t("language")}</span>
              <div
                className="language-options"
                role="group"
                aria-label={t("language")}
              >
                {(
                  [
                    ["zh-CN", t("chinese")],
                    ["en-US", t("english")],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className={`language-option ${language === value ? "is-selected" : ""}`}
                    aria-pressed={language === value}
                    onClick={() => setLanguage(value)}
                  >
                    <span>{label}</span>
                    {language === value && (
                      <span className="theme-check">✓</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="settings-section-panel" id="appearance">
            <div className="settings-section-title">
              <span className="title-kicker">02</span>
              <div>
                <h2>{t("appearance")}</h2>
                <p>{t("system")}</p>
              </div>
            </div>
            <div className="theme-options settings-theme-options">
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
          </section>

          <div className="settings-note">
            <Icon name="shield" size={15} />
            <span>{t("permissionDetail")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
