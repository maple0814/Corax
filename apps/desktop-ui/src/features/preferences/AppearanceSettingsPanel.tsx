import { Button } from "@base-ui/react/button";
import { FontPicker } from "./FontPicker.js";
import type { Localized } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { Choice, Row, Range, Switch } from "./Controls.js";
import {
  modes,
  palettes,
  themePresets,
  type AppearancePreferences,
} from "./model.js";
import { ThemePreview } from "./ThemePreview.js";

type Props = Localized & {
  preferences: AppearancePreferences;
  update: (change: Partial<AppearancePreferences>) => void;
};
export function ThemeSettings({
  t,
  preferences: p,
  update,
  quick,
}: Props & { quick?: () => void }) {
  return (
    <>
      {quick ? (
        <>
          <div className="quick-appearance">
            <h2>{t("appearance")}</h2>
            <Button onClick={quick}>
              {t("refreshAppearance")} <Icon name="right" size={14} />
            </Button>
          </div>
          <Row hint="" title={t("colorScheme")} id="pref-colorScheme">
            <div className="language-options">
              {modes.map((value) => (
                <Button
                  type="button"
                  key={value}
                  className="language-option"
                  aria-pressed={p.theme === value}
                  onClick={() => update({ theme: value })}
                >
                  {t(value)}
                </Button>
              ))}
            </div>
          </Row>
        </>
      ) : (
        <>
          <h2 id="pref-colorScheme">{t("colorScheme")}</h2>
          <div
            className="settings-theme-options"
            role="group"
            aria-label={t("colorScheme")}
          >
            {modes.map((value) => (
              <Button
                type="button"
                className="theme-option"
                aria-pressed={value === p.theme}
                key={value}
                onClick={() => update({ theme: value })}
              >
                <ThemePreview mode={value} preset={p.preset} />
                <span className="theme-label">
                  <span>
                    {value === "system" || p.preset !== "classic" ? (
                      t(value)
                    ) : (
                      <>
                        {t(value === "light" ? "themePaper" : "themeNightfall")}{" "}
                        <small>{t(value)}</small>
                      </>
                    )}
                  </span>
                  {value === p.theme && <Icon name="check" size={16} />}
                </span>
              </Button>
            ))}
          </div>
        </>
      )}
      <h2 className={quick ? "sr-only" : undefined} id="pref-themePreset">
        {t("themePreset")}
      </h2>
      <div
        className="preset-options"
        role="group"
        aria-labelledby="pref-themePreset"
      >
        {themePresets.map((preset) => (
          <Button
            type="button"
            className="preset-option"
            key={preset}
            aria-pressed={p.preset === preset}
            onClick={() => update({ preset })}
          >
            <ThemePreview mode={p.theme} preset={preset} />
            <span className="theme-label">
              {t(`preset_${preset}`)}
              {p.preset === preset && <Icon name="check" size={16} />}
            </span>
          </Button>
        ))}
      </div>
    </>
  );
}
function AccentSettings({ t, preferences: p, update }: Props) {
  return (
    <>
      <h2 id="pref-accentPalette">{t("accentPalette")}</h2>
      <div
        className="palette-options"
        role="group"
        aria-label={t("accentPalette")}
      >
        {palettes.map((value) => (
          <Button
            key={value}
            type="button"
            className="palette-option"
            data-palette={value}
            aria-pressed={p.palette === value}
            onClick={() => update({ palette: value })}
          >
            <span className="palette-swatch" aria-hidden="true">
              {p.palette === value && <Icon name="check" size={14} />}
            </span>
            {t(`palette_${value}`)}
          </Button>
        ))}
      </div>
    </>
  );
}
function InterfaceSettings({ t, preferences: p, update }: Props) {
  return (
    <>
      <h2>{t("interfaceSettings")}</h2>
      <div className="setting-card">
        <Row title={t("contrast")} hint={t("contrastHint")} id="pref-contrast">
          <Choice
            label={t("contrast")}
            value={p.contrast}
            options={[
              ["standard", t("contrastStandard")],
              ["high", t("contrastHigh")],
            ]}
            onChange={(contrast) => update({ contrast })}
          />
        </Row>
        <Row title={t("glassOpacity")} hint={t("glassHint")}>
          <Range
            field="glassOpacity"
            label={t("glassOpacity")}
            unit="%"
            value={p.glassOpacity}
            onChange={(glassOpacity) => update({ glassOpacity })}
          />
        </Row>
        <Row
          title={t("chatWidth")}
          hint={t("chatWidthHint")}
          id="pref-chatWidth"
        >
          <Choice
            label={t("chatWidth")}
            value={p.chatWidth}
            options={[
              ["compact", t("chatWidthCompact")],
              ["comfortable", t("chatWidthComfortable")],
              ["wide", t("chatWidthWide")],
            ]}
            onChange={(chatWidth) => update({ chatWidth })}
          />
        </Row>
        <Row
          title={t("effortDisplay")}
          hint={t("effortHint")}
          id="pref-effortDisplay"
        >
          <Choice
            label={t("effortDisplay")}
            value={p.effortDisplay}
            options={[
              ["label", t("effortLabel")],
              ["bars", t("effortBars")],
            ]}
            onChange={(effortDisplay) => update({ effortDisplay })}
          />
        </Row>
        <Row
          title={t("reduceMotion")}
          hint={t("reduceMotionHint")}
          id="pref-reduceMotion"
        >
          <Switch
            label={t("reduceMotion")}
            checked={p.reduceMotion}
            onChange={(reduceMotion) => update({ reduceMotion })}
          />
        </Row>
        <Row title={t("panelDuration")} hint={t("panelDurationHint")}>
          <Range
            field="panelDuration"
            label={t("panelDuration")}
            unit={t("msUnit")}
            disabled={p.reduceMotion}
            value={p.panelDuration}
            onChange={(panelDuration) => update({ panelDuration })}
          />
        </Row>
      </div>
    </>
  );
}
function Typography({ t, preferences: p, update }: Props) {
  return (
    <>
      <h2>{t("typography")}</h2>
      <div className="setting-card">
        <Row
          title={t("interfaceFont")}
          hint={t("interfaceFontHint")}
          id="pref-interfaceFont"
        >
          <div className="pref-font">
            <FontPicker
              t={t}
              label={t("interfaceFont")}
              value={p.interfaceFont}
              fallback="system"
              onChange={(interfaceFont) => update({ interfaceFont })}
            />
            <Range
              field="interfaceSize"
              label={t("interfaceSize")}
              unit="px"
              value={p.interfaceSize}
              onChange={(interfaceSize) => update({ interfaceSize })}
            />
          </div>
        </Row>
        <Row
          title={t("inputFont")}
          hint={t("inputFontHint")}
          id="pref-inputFont"
        >
          <div className="pref-font">
            <FontPicker
              t={t}
              label={t("inputFont")}
              value={p.inputFont}
              fallback="inherit"
              onChange={(inputFont) => update({ inputFont })}
            />
            <Range
              field="inputSize"
              label={t("inputSize")}
              unit="px"
              value={p.inputSize}
              onChange={(inputSize) => update({ inputSize })}
            />
          </div>
        </Row>
        <Row title={t("codeFont")} hint={t("codeFontHint")} id="pref-codeFont">
          <div className="pref-font">
            <FontPicker
              t={t}
              code
              label={t("codeFont")}
              value={p.codeFont}
              fallback="system"
              onChange={(codeFont) => update({ codeFont })}
            />
            <Range
              field="codeSize"
              label={t("codeSize")}
              unit="px"
              value={p.codeSize}
              onChange={(codeSize) => update({ codeSize })}
            />
          </div>
        </Row>
        <Row
          title={t("chatTextSize")}
          hint={t("chatTextSizeHint")}
          id="pref-chatTextSize"
        >
          <Choice
            label={t("chatTextSize")}
            value={p.chatTextSize}
            options={[
              ["small", t("sizeSmall")],
              ["medium", t("sizeMedium")],
              ["large", t("sizeLarge")],
            ]}
            onChange={(chatTextSize) => update({ chatTextSize })}
          />
        </Row>
        <Row title={t("codeWrap")} hint={t("codeWrapHint")} id="pref-codeWrap">
          <Switch
            label={t("codeWrap")}
            checked={p.codeWrap}
            onChange={(codeWrap) => update({ codeWrap })}
          />
        </Row>
        <div className="type-preview">
          <span>{t("typeExample")}</span>
          <pre>{t("codeExample")}</pre>
        </div>
      </div>
    </>
  );
}
export function AppearanceSettingsPanel({
  reset,
  ...props
}: Props & { reset: () => void }) {
  const { t } = props;
  return (
    <section id="appearance" className="settings-section-panel">
      <ThemeSettings {...props} />
      <AccentSettings {...props} />
      <InterfaceSettings {...props} />
      <Typography {...props} />
      <div className="appearance-reset-row">
        <p>{t("appearanceResetHint")}</p>
        <Button type="button" className="field-control" onClick={reset}>
          {t("resetAppearance")}
        </Button>
      </div>
    </section>
  );
}
