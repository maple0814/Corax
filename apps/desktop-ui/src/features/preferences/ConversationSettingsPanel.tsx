import { chatPermissionModes } from "@corax/protocol";
import type { LocalizedView } from "../../app/workbench.js";
import type { GeneralPreferences } from "./model.js";
import {
  permissionHints,
  permissionNames,
} from "../workbench/permission-labels.js";
import { Choice, Row, Switch } from "./Controls.js";

export function ConversationSettingsPanel({
  t,
  preferences,
  update,
}: LocalizedView & {
  preferences: GeneralPreferences;
  update: (change: Partial<GeneralPreferences>) => void;
}) {
  return (
    <section id="conversation" className="settings-section-panel">
      <h2>{t("chatInputGroup")}</h2>
      <div className="setting-card">
        <Row
          title={t("sendShortcut")}
          hint={t(
            preferences.sendShortcut === "enter"
              ? "composerHint"
              : "composerHintModEnter",
          )}
          id="pref-sendShortcut"
        >
          <Choice
            label={t("sendShortcut")}
            value={preferences.sendShortcut}
            options={[
              ["enter", t("sendWithEnter")],
              ["mod-enter", t("sendWithModEnter")],
            ]}
            onChange={(sendShortcut) => update({ sendShortcut })}
          />
        </Row>
      </div>
      <h2>{t("chatAccessGroup")}</h2>
      <p>{t("permissionDefaultScopeHint")}</p>
      <div className="setting-card">
        <Row
          title={t("permissionDefault")}
          hint={t(permissionHints[preferences.defaultPermission])}
          id="pref-permissionDefault"
        >
          <Choice
            label={t("permissionDefault")}
            value={preferences.defaultPermission}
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
            checked={preferences.confirmStop}
            onChange={(confirmStop) => update({ confirmStop })}
          />
        </Row>
      </div>
    </section>
  );
}
