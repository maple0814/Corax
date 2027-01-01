import { managedFor } from "@corax/protocol";
import { routeModelLabel } from "../features/providers/model-label.js";
import { modelConnection, remoteAgent } from "@corax/protocol";

import { displayFingerprint } from "../features/preferences/model.js";
import { Popover } from "@base-ui/react/popover";
import { FloatingPanel } from "./ui/FloatingPanel.js";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { PreferencesContext } from "../features/preferences/runtime.js";
import { displayKey } from "../features/providers/model-label.js";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import type {
  ModelOption,
  ModelSelection,
  ProviderSettings,
} from "@corax/protocol";
import type { Localized } from "../app/workbench.js";
import { ModelTraits } from "../features/workbench/ModelTraits.js";
import { pickerSelection } from "../features/workbench/model-selection.js";
import { Icon } from "./Icon.js";
import { AgentMark } from "./AgentMark.js";
import { markForModelRef } from "../features/providers/agent-identity.js";
import { composerModelSources } from "../features/workbench/composer-models.js";

function moveOption(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>(
      "button:not(:disabled)",
    ),
  );
  const index = items.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const step = event.key === "ArrowDown" ? 1 : -1;
  items[(index + items.length + step) % items.length].focus();
}
type Props = Localized & {
  models: ModelOption[];
  displayed?: ModelSelection;
  source: "modelNextTurn" | "threadModel" | "useProjectDefaultModel";
  canFollow: boolean;
  unassigned: boolean;
  followLabel: "followThreadModel" | "useProjectDefaultModel";
  choose: (next?: ModelSelection) => void;
  disabled: boolean;
  lockedName?: string;
  providers?: ProviderSettings;
  onManageProviders?: () => void;
  onBrowseModels?: () => void;
};
export function ComposerModel({
  t,
  models,
  displayed,
  source,
  canFollow,
  unassigned,
  followLabel,
  choose,
  disabled,
  lockedName,
  providers,
  onManageProviders,
  onBrowseModels,
}: Props) {
  const {
    general: { favoriteModels, hiddenModels },
    appearance: { effortDisplay },
  } = useContext(PreferencesContext);
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [sourceId, setSourceId] = useState("all");
  const current = models.find((m) => m.id === displayed?.id);
  const connection = modelConnection(providers, current?.id);
  const label = (item: ModelOption) =>
    remoteAgent(item.id)
      ? routeModelLabel(item.id)
      : item.name.replace(/^Codex · /, "");
  const station = (item: ModelOption) =>
    modelConnection(providers, item.id)?.name ?? t("routeLocal");
  const favorites = new Set(
    models
      .filter((item) => favoriteModels.includes(displayFingerprint(item.id)))
      .map(label),
  );
  const availableModels = models
    .filter(
      (m) =>
        m.id === current?.id ||
        !hiddenModels.includes(displayFingerprint(m.id)),
    )
    .sort((a, b) => {
      const nameA = label(a),
        nameB = label(b);
      return (
        Number(favorites.has(nameB)) - Number(favorites.has(nameA)) ||
        nameA.localeCompare(nameB, undefined, { numeric: true }) ||
        station(a).localeCompare(station(b))
      );
    });
  const sources = composerModelSources(availableModels, providers, {
    codex: t("codex"),
    claude: t("agentClaude"),
    other: t("otherModels"),
  });
  const activeSource =
    sources.find((item) => item.id === sourceId) ??
    sources.find((item) => item.modelIds.includes(current?.id ?? "")) ??
    sources[0];
  const effort = displayed?.effort;
  const intensity = effort && current ? current.efforts.indexOf(effort) + 1 : 0;
  const search = displayKey(query);
  const visible = search
    ? availableModels.filter((m) =>
        displayKey(label(m) + " " + station(m)).includes(search),
      )
    : availableModels;
  const filtered = activeSource
    ? visible.filter((model) => activeSource?.modelIds.includes(model.id))
    : visible;
  const fallback = !search
    ? filtered.find(
        (model) =>
          model.id === providers?.managed?.fallback && model !== current,
      )
    : undefined;
  const title =
    lockedName ??
    (current
      ? label(current) + (connection ? " · " + connection.name : "")
      : undefined) ??
    (displayed?.id ? t("executorMissing") : undefined) ??
    t(unassigned ? "chooseModel" : "codexModel");
  const tierName =
    !lockedName &&
    current?.serviceTiers?.find((tier) => tier.id === displayed?.serviceTier)
      ?.name;
  const hint = lockedName || unassigned ? title : `${title} · ${t(source)}`;
  const mark = displayed
    ? markForModelRef(displayed.id, providers)
    : lockedName
      ? "unknown"
      : "codex";
  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const available = !disabled && !lockedName;
  useLayoutEffect(() => {
    if (!available) {
      setOpen(false);
      setQuery("");
    }
  }, [available]);
  const expanded = open && available;
  return (
    <div className="model-picker" ref={container}>
      <Popover.Root
        open={expanded}
        onOpenChange={(next) => {
          if (!next) return close();
          onBrowseModels?.();
          setOpen(true);
        }}
      >
        <Popover.Trigger
          className="model-picker-button"
          data-testid="model-picker-button"
          type="button"
          disabled={disabled || !!lockedName}
          aria-label={`${t("model")}: ${hint}${!lockedName && effort ? ` · ${t("reasoningEffort")}: ${effort}` : ""}${tierName ? ` · ${t("modelSpeed")}: ${tierName}` : ""}`}
          title={hint}
        >
          <AgentMark kind={mark} size={16} />
          {current && connection && !lockedName && remoteAgent(current.id) ? (
            <>
              <span>{label(current)}</span>
              <span className="model-picker-current-station">
                · {connection.name}
              </span>
            </>
          ) : (
            <span>{title}</span>
          )}
          {!lockedName &&
            effort &&
            (effortDisplay === "label" || !current || !intensity ? (
              <span className="effort-label">{effort}</span>
            ) : (
              <span
                className="effort-bars"
                title={`${t("reasoningEffort")}: ${effort}`}
              >
                {current.efforts.map((level, index) => (
                  <b
                    key={level}
                    className={index < intensity ? "is-lit" : ""}
                    style={{
                      height: `${((index + 1) * 100) / current.efforts.length}%`,
                    }}
                  />
                ))}
              </span>
            ))}
          {tierName && <span className="model-speed-label">{tierName}</span>}
          <Icon name="chevron" size={14} />
        </Popover.Trigger>
        {/* WebKit may suspend exit frames while the window is covered. */}
        {expanded && (
          <FloatingPanel
            container={container}
            className="model-picker-menu"
            label={t("model")}
            side="top"
          >
            <nav className="model-source-rail" aria-label={t("providerTitle")}>
              <div className="model-source-list" onKeyDown={moveOption}>
                {sources.map((item) => (
                  <Button
                    type="button"
                    className="model-source-option"
                    key={item.id}
                    aria-label={item.label}
                    title={item.label}
                    aria-pressed={item.id === activeSource?.id}
                    onClick={() => setSourceId(item.id)}
                  >
                    <AgentMark kind={item.mark} size={20} />
                  </Button>
                ))}
              </div>
              {onManageProviders && (
                <Button
                  type="button"
                  className="model-source-option model-source-manage"
                  aria-label={t("manageProviders")}
                  title={t("manageProviders")}
                  onClick={() => {
                    close();
                    onManageProviders();
                  }}
                >
                  <Icon name="plus" size={22} />
                </Button>
              )}
            </nav>
            <div className="model-picker-body">
              <div className="models-column">
                <label>
                  <Icon name="search" size={16} />
                  {/* A search edit must never implicitly submit the surrounding chat form. */}
                  <Input
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.preventDefault();
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        container.current
                          ?.querySelector<HTMLButtonElement>(
                            ".model-list button:not(:disabled)",
                          )
                          ?.focus();
                      }
                    }}
                    form=""
                    className="model-picker-search"
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("routeSearch")}
                    aria-label={t("routeSearch")}
                  />
                </label>
                <div className="model-list" onKeyDown={moveOption}>
                  {canFollow && (
                    <Button
                      type="button"
                      className="model-picker-option model-picker-follow"
                      onClick={() => {
                        choose();
                        close();
                      }}
                    >
                      <span className="model-picker-option-name">
                        {t(followLabel)}
                      </span>
                    </Button>
                  )}
                  {!filtered.length && !canFollow && (
                    <p>
                      {t(models.length ? "noModelsMatch" : "modelsUnavailable")}
                    </p>
                  )}
                  {(fallback
                    ? [
                        fallback,
                        ...filtered.filter((item) => item !== fallback),
                      ]
                    : filtered
                  ).map((model) => (
                    <Button
                      className="model-picker-option"
                      type="button"
                      key={model.id}
                      title={label(model) + " · " + station(model)}
                      aria-label={[
                        activeSource?.label,
                        ...(model === fallback ? [t("managed_fallback")] : []),
                        label(model),
                        station(model),
                      ].join(" · ")}
                      aria-pressed={model === current}
                      onClick={() => {
                        choose(pickerSelection(model, displayed));
                        close();
                      }}
                    >
                      <span className="model-picker-option-name">
                        {model === fallback && t("managed_fallback") + " · "}
                        {label(model)}{" "}
                        {managedFor(providers?.managed, model.id)?.name}
                      </span>
                      <span className="model-picker-station" dir="auto">
                        {station(model)}
                      </span>
                      <span className="model-picker-check">
                        {model === current && <Icon name="check" size={15} />}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
              {current && displayed && (
                <ModelTraits
                  model={current}
                  displayed={displayed}
                  mark={mark}
                  t={t}
                  choose={choose}
                  close={close}
                />
              )}
            </div>
          </FloatingPanel>
        )}
      </Popover.Root>
    </div>
  );
}
