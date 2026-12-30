import { chatPermissionModes } from "@corax/protocol";
import {
  permissionNames,
  permissionHints,
} from "../workbench/permission-labels.js";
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
      <h2>{t("conversationActions")}</h2>
      <div className="setting-card">
        <Row
          title={t("sendShortcut")}
          hint={t(
            p.sendShortcut === "enter"
              ? "composerHint"
              : "composerHintModEnter",
          )}
          id="pref-sendShortcut"
        >
          <Choice
            label={t("sendShortcut")}
            value={p.sendShortcut}
            options={[
              ["enter", t("sendWithEnter")],
              ["mod-enter", t("sendWithModEnter")],
            ]}
            onChange={(sendShortcut) => update({ sendShortcut })}
          />
        </Row>
        <Row
          title={t("permissionDefault")}
          hint={t(permissionHints[p.defaultPermission])}
          id="pref-defaultPermission"
        >
          <Choice
            label={t("permissionDefault")}
            value={p.defaultPermission}
            options={chatPermissionModes.map((mode) => [
              mode,
              t(permissionNames[mode]),
            ])}
            onChange={(defaultPermission) => update({ defaultPermission })}
          />
        </Row>
        <Row
          title={t("confirmStop")}
          hint={t("confirmStopHint")}
          id="pref-confirmStop"
        >
          <Switch
            label={t("confirmStop")}
            checked={p.confirmStop}
            onChange={(confirmStop) => update({ confirmStop })}
          />
        </Row>
      </div>
    </section>
  );
}
