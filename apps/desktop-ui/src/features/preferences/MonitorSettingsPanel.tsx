import type { Localized } from "../../app/workbench.js";
import type { GeneralPreferences } from "./model.js";
import { Row, Switch } from "./Controls.js";

export const monitorFields = [
  "autoOpenMonitor",
  "showEndedAgents",
  "showNativeChildren",
] as const;

export function MonitorSettingsPanel({
  t,
  preferences,
  update,
}: Localized & {
  preferences: GeneralPreferences;
  update: (change: Partial<GeneralPreferences>) => void;
}) {
  return (
    <section id="monitor" className="settings-section-panel">
      <h2>{t("monitorSettings")}</h2>
      <p>{t("monitorScope")}</p>
      <div className="setting-card">
        {monitorFields.map((field) => (
          <Row
            key={field}
            id={`pref-${field}`}
            title={t(field)}
            hint={t(`${field}Hint`)}
          >
            <Switch
              label={t(field)}
              checked={preferences[field]}
              onChange={(value) => update({ [field]: value })}
            />
          </Row>
        ))}
      </div>
    </section>
  );
}
