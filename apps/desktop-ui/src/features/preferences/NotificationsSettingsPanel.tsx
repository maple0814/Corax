import type { LocalizedView } from "../../app/workbench.js";
import { NotificationSettings } from "../notifications/NotificationSettings.js";
import type { GeneralPreferences } from "./model.js";

export function NotificationsSettingsPanel({
  t,
  preferences,
  update,
}: LocalizedView & {
  preferences: GeneralPreferences;
  update: (change: Partial<GeneralPreferences>) => void;
}) {
  return (
    <section id="notifications" className="settings-section-panel">
      <NotificationSettings
        t={t}
        value={preferences.notices}
        update={(notices) => update({ notices })}
      />
    </section>
  );
}
