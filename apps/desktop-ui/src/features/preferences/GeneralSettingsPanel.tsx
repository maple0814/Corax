import { Button } from "@base-ui/react/button";
import type { LocalizedView } from "../../app/workbench.js";
import type { GeneralPreferences } from "./model.js";
import { Choice, Row, Switch } from "./Controls.js";

export function GeneralSettingsPanel({
  t,
  language,
  preferences: p,
  update,
}: LocalizedView & {
  preferences: GeneralPreferences;
  update: (change: Partial<GeneralPreferences>) => void;
}) {
  return (
    <section id="general" className="settings-section-panel">
      <h2>{t("languageAndTime")}</h2>
      <div className="setting-card">
        <Row title={t("language")} hint={t("languageHint")} id="pref-language">
          <div
            className="language-options"
            role="group"
            aria-label={t("language")}
          >
            {(["zh-CN", "en-US"] as const).map((value) => (
              <Button
                type="button"
                key={value}
                className="language-option"
                aria-pressed={language === value}
                onClick={() => update({ language: value })}
              >
                {t(value === "zh-CN" ? "chinese" : "english")}
              </Button>
            ))}
          </div>
        </Row>
        <Row
          title={t("timeFormat")}
          hint={t("timeFormatHint")}
          id="pref-timeFormat"
        >
          <Choice
            label={t("timeFormat")}
            value={p.timeFormat}
            options={[
              ["locale", t("timeFormatLocale")],
              ["12-hour", t("timeFormat12Hour")],
              ["24-hour", t("timeFormat24Hour")],
            ]}
            onChange={(timeFormat) => update({ timeFormat })}
          />
        </Row>
      </div>
      <h2>{t("conversationListSettings")}</h2>
      <div className="setting-card">
        <Row
          title={t("sessionSort")}
          hint={t("sessionSortHint")}
          id="pref-sessionSort"
        >
          <Choice
            label={t("sessionSort")}
            value={p.sessionSort}
            options={[
              ["recent", t("sessionSortRecent")],
              ["oldest", t("sessionSortOldest")],
            ]}
            onChange={(sessionSort) => update({ sessionSort })}
          />
        </Row>
        <Row
          title={t("showCompleted")}
          hint={t("showCompletedHint")}
          id="pref-showCompleted"
        >
          <Switch
            label={t("showCompleted")}
            checked={p.showCompleted}
            onChange={(showCompleted) => update({ showCompleted })}
          />
        </Row>
      </div>
    </section>
  );
}
