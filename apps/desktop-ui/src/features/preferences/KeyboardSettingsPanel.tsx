import type { Localized } from "../../app/workbench.js";
import type { GeneralPreferences } from "./model.js";
import { workbenchKeys } from "./settings-catalog.js";

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="settings-keys">
      {keys.map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
    </span>
  );
}
export function KeyboardSettingsPanel({
  t,
  shortcut,
}: Localized & { shortcut: GeneralPreferences["sendShortcut"] }) {
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";
  return (
    <section id="keybindings" className="settings-section-panel">
      <h2>{t("settingsNavigationKeys")}</h2>
      <div className="setting-card">
        {workbenchKeys.map(([key, ...binding]) => (
          <div key={key} className="settings-row" id={`pref-${key}`}>
            <strong>{t(key)}</strong>
            <Keys keys={[modifier, ...binding]} />
          </div>
        ))}
        <div className="settings-row">
          <strong>{t("searchSettings")}</strong>
          <Keys keys={["/"]} />
        </div>
      </div>
      <h2>{t("settingsInputKeys")}</h2>
      <div className="setting-card">
        <div className="settings-row">
          <strong>{t("sendShortcut")}</strong>
          <Keys keys={shortcut === "enter" ? ["Enter"] : [modifier, "Enter"]} />
        </div>
        <div className="settings-row">
          <strong>{t("insertLineBreak")}</strong>
          <Keys keys={shortcut === "enter" ? ["Shift", "Enter"] : ["Enter"]} />
        </div>
      </div>
    </section>
  );
}
