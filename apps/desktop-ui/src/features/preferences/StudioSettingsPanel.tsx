import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useMemo, useState } from "react";
import {
  editors,
  type ModelOption,
  type ProviderSettings,
} from "@corax/protocol";
import type { LocalizedView } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { AgentMark } from "../../components/AgentMark.js";
import { displayKey } from "../providers/model-label.js";
import { markForModelRef } from "../providers/agent-identity.js";
import { Choice, Row } from "./Controls.js";
import { displayFingerprint, type GeneralPreferences } from "./model.js";

function editorLabels(system: string) {
  return {
    system,
    code: "Visual Studio Code",
    cursor: "Cursor",
    windsurf: "Windsurf",
    zed: "Zed",
    idea: "IntelliJ IDEA",
    webstorm: "WebStorm",
    pycharm: "PyCharm",
  };
}

type DisplayList = "favoriteModels" | "hiddenModels";

export function StudioSettingsPanel({
  t,
  preferences,
  update,
  models,
  providers,
  displayedModelId,
}: LocalizedView & {
  preferences: GeneralPreferences;
  update: (change: Partial<GeneralPreferences>) => void;
  models: ModelOption[];
  providers?: ProviderSettings;
  displayedModelId?: string;
}) {
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState(false);
  const labels = editorLabels(t("studioSystem"));
  const list = useMemo(
    () =>
      [...new Map(models.map((model) => [model.id, model])).values()].filter(
        (model) =>
          !query ||
          displayKey(`${model.name} ${model.id}`).includes(displayKey(query)),
      ),
    [models, query],
  );
  function toggle(field: DisplayList, id: string) {
    const fingerprint = displayFingerprint(id);
    const current = preferences[field];
    const has = current.includes(fingerprint);
    if (!has && current.length >= 12) {
      setNotice(true);
      return;
    }
    setNotice(false);
    update({
      [field]: has
        ? current.filter((value) => value !== fingerprint)
        : [...current, fingerprint],
    });
  }
  return (
    <section id="studio" className="settings-section-panel">
      <h2>{t("editorGroup")}</h2>
      <div className="setting-card">
        <Row
          title={t("studioEditor")}
          hint={t("studioPathHint")}
          id="pref-studioEditor"
        >
          <Choice
            label={t("studioEditor")}
            value={preferences.editor}
            options={editors.map((value) => [value, labels[value]])}
            onChange={(editor) => update({ editor })}
          />
        </Row>
      </div>
      <h2 id="pref-modelDisplaySettings">{t("modelDisplaySettings")}</h2>
      <p>{t("modelDisplaySettingsHint")}</p>
      <div className="settings-model-search">
        <Icon name="search" size={16} />
        <Input
          placeholder={t("searchModels")}
          id="pref-searchModels"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          aria-label={t("searchModels")}
        />
        {query && (
          <Button
            type="button"
            aria-label={t("settingsClear")}
            onClick={() => setQuery("")}
          >
            <Icon name="close" size={14} />
          </Button>
        )}
      </div>
      {notice && <p role="status">{t("modelDisplayLimit")}</p>}
      {list.length ? (
        <div className="setting-card model-display-list">
          {list.map((model, index) => {
            const fingerprint = displayFingerprint(model.id);
            const favorite = preferences.favoriteModels.includes(fingerprint);
            const hidden = preferences.hiddenModels.includes(fingerprint);
            return (
              <div className="settings-row model-display-row" key={model.id}>
                <div className="model-display-identity">
                  <AgentMark kind={markForModelRef(model.id, providers)} />
                  <div>
                    <strong>{model.name}</strong>
                    {model.id === displayedModelId && (
                      <span className="model-display-current">
                        {t("selectedInComposer")}
                      </span>
                    )}
                    {!model.id.startsWith("remote:") &&
                      model.id !== model.name && <p>{model.id}</p>}
                    {hidden && (
                      <span className="model-display-hidden">
                        {t("modelHidden")}
                      </span>
                    )}
                  </div>
                </div>
                <div className="model-display-actions">
                  <Button
                    type="button"
                    className="field-control"
                    id={index === 0 ? "pref-favoriteModel" : undefined}
                    aria-pressed={favorite}
                    aria-label={`${t(favorite ? "unfavoriteModel" : "favoriteModel")} · ${model.name}`}
                    onClick={() => toggle("favoriteModels", model.id)}
                  >
                    <Icon name="star" size={14} />
                    {t(favorite ? "unfavoriteModel" : "favoriteModel")}
                  </Button>
                  <Button
                    type="button"
                    className="field-control"
                    id={index === 0 ? "pref-hideModel" : undefined}
                    aria-pressed={hidden}
                    aria-label={`${t(hidden ? "restoreModel" : "hideModel")} · ${model.name}`}
                    onClick={() => toggle("hiddenModels", model.id)}
                  >
                    {t(hidden ? "restoreModel" : "hideModel")}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="settings-note">
          {t(models.length ? "settingsNone" : "modelCatalogEmpty")}
        </p>
      )}
    </section>
  );
}
