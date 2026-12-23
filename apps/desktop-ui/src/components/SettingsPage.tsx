import {
  ExtensionPanel,
  type ExtensionApi,
} from "../features/extensions/ExtensionPanel.js";
import {
  MemoryInspector,
  type MemoryApi,
} from "../features/memory/MemoryInspector.js";
import { useState } from "react";
import { CORAX_VERSION } from "@corax/protocol";
import type { ReactElement } from "react";
import type { Preferences, Theme } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = Preferences & {
  models?: import("@corax/protocol").ModelOption[];
  executor?: string;
  setExecutor?: (id: string) => void;
  apiEnabled?: boolean;
  onBack: () => void;
  extension?: ExtensionApi;
  memory?: MemoryApi;
  sessionId?: string;
  backup?: () => Promise<string>;
  codexVersion?: string;
};

export function SettingsPage({
  t,
  language,
  setLanguage,
  theme,
  setTheme,
  models,
  executor,
  setExecutor,
  apiEnabled,
  onBack,
  backup,
  extension,
  memory,
  sessionId,
  codexVersion,
}: Props): ReactElement {
  const [snapshot, setSnapshot] = useState<string>();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!backup || saving) return;
    setSaving(true);
    try {
      setSnapshot(await backup());
    } catch {
      setSnapshot("failed");
    } finally {
      setSaving(false);
    }
  };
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
            <a className="settings-section-link" href="#executor">
              {t("executorTitle")}
            </a>
            <a className="settings-section-link" href="#history">
              {t("localHistory")}
            </a>
            {memory && (
              <a className="settings-section-link" href="#memory">
                {t("memoryTitle")}
              </a>
            )}
            {extension && (
              <a className="settings-section-link" href="#extensions">
                {t("extensionTitle")}
              </a>
            )}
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

          <section
            className="settings-section-panel memory-panel"
            id="executor"
          >
            <h2>{t("executorTitle")}</h2>
            <p>{t("executorHint")}</p>
            <select
              value={executor}
              aria-label={t("executorTitle")}
              onChange={(e) => setExecutor?.(e.target.value)}
            >
              <option value="">{t("executorAuto")}</option>
              {models?.map((m) => (
                <option value={m.id} key={m.id}>
                  Codex · {m.id}
                </option>
              ))}
              <option value="api:deepseek" disabled={!apiEnabled}>
                DeepSeek API · deepseek-v4-pro{" "}
                {apiEnabled ? "" : t("apiDisabled")}
              </option>
            </select>
            <p>
              Codex {codexVersion ?? "—"} · {t("readOnly")} + {t("createFiles")}
            </p>
          </section>
          <section className="settings-section-panel" id="history">
            <div className="settings-section-title">
              <span className="title-kicker">03</span>
              <div>
                <h2>{t("localHistory")}</h2>
                <p>
                  Corax {CORAX_VERSION} · Codex {codexVersion ?? "—"}
                </p>
              </div>
            </div>
            <div className="settings-field">
              <span>{t("backupHint")}</span>
              <button
                type="button"
                className="language-option"
                disabled={!backup || saving}
                onClick={() => void save()}
              >
                {t("saveBackup")}
              </button>
            </div>
            <p role="status">
              {snapshot === "failed" ? t("backupFailed") : snapshot}
            </p>
          </section>
          {memory && (
            <MemoryInspector
              key={executor}
              api={memory}
              t={t}
              sessionId={sessionId}
            />
          )}
          {extension && <ExtensionPanel api={extension} t={t} />}
          <div className="settings-note">
            <Icon name="shield" size={15} />
            <span>{t("permissionDetail")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
