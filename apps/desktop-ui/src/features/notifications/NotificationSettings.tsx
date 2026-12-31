import { useEffect, useState } from "react";
import { Input } from "@base-ui/react/input";
import type { Localized } from "../../app/workbench.js";
import { Row, Switch } from "../preferences/Controls.js";
import { permission } from "./bridge.js";
import { categories, validTime, type NoticePreferences } from "./policy.js";
export function NotificationSettings({
  t,
  value,
  update,
}: Localized & {
  value: NoticePreferences;
  update: (p: NoticePreferences) => void;
}) {
  const [status, set] = useState<
    "denied" | "unavailable" | "checking" | "granted"
  >();
  useEffect(() => {
    if (!value.enabled) return;
    let live = true;
    const check = () =>
      void permission(false).then((s) => {
        if (live) set(s);
      });
    check();
    window.addEventListener("focus", check);
    return () => {
      live = false;
      window.removeEventListener("focus", check);
    };
  }, [value.enabled]);
  async function toggle(enabled: boolean) {
    if (!enabled) {
      set(undefined);
      update({ ...value, enabled });
      return;
    }
    set("checking");
    const next = await permission(true);
    set(next);
    if (next === "granted") update({ ...value, enabled });
  }
  return (
    <>
      <h2>{t("desktopNotices")}</h2>
      <p>{t("notificationsSettingsHint")}</p>
      <div className="setting-card">
        <Row
          id="pref-desktopNotices"
          title={t("noticeEnable")}
          hint={t("noticeHint")}
        >
          <Switch
            label={t("noticeEnable")}
            checked={value.enabled}
            disabled={status === "checking"}
            onChange={(enabled) => void toggle(enabled)}
          />
        </Row>
        {status && status !== "granted" && (
          <p role="status">{t(`notice_${status}`)}</p>
        )}
      </div>
      {value.enabled && (
        <>
          <h2>{t("noticeEvents")}</h2>
          <div className="setting-card">
            {categories.map((category) => (
              <Row
                key={category}
                id={`pref-notice_${category}`}
                title={t(`notice_${category}`)}
                hint={t(`noticeHint_${category}`)}
              >
                <Switch
                  label={t(`notice_${category}`)}
                  checked={value[category]}
                  onChange={(v) => update({ ...value, [category]: v })}
                />
              </Row>
            ))}
          </div>
          <h2>{t("noticeSchedule")}</h2>
          <div className="setting-card">
            <Row
              id="pref-noticeQuiet"
              title={t("noticeQuiet")}
              hint={t("noticeQuietHint")}
            >
              <Switch
                label={t("noticeQuiet")}
                checked={value.quiet}
                onChange={(quiet) => update({ ...value, quiet })}
              />
            </Row>
            {value.quiet && (
              <Row
                id="pref-noticeHours"
                title={t("noticeHours")}
                hint={t(
                  value.start === value.end
                    ? "noticeDay"
                    : value.start > value.end
                      ? "noticeNight"
                      : "noticeLocal",
                )}
              >
                <div className="settings-notice-hours">
                  {(["start", "end"] as const).map((key) => (
                    <Input
                      key={key}
                      type="time"
                      aria-label={t(`notice_${key}`)}
                      value={value[key]}
                      onChange={(e) => {
                        const v = e.currentTarget.value;
                        if (validTime(v)) update({ ...value, [key]: v });
                      }}
                    />
                  ))}
                </div>
              </Row>
            )}
          </div>
        </>
      )}
    </>
  );
}
