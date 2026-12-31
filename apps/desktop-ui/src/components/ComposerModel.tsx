import { modelConnection } from "@corax/protocol";
import type { ChatPermissionControl } from "../features/workbench/use-chat-permission.js";
import { transportLabel } from "../features/providers/transports.js";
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
  runtimeChoice?: ChatPermissionControl;
  onManageProviders?: () => void;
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
  runtimeChoice,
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
  const availableModels = models
    .filter(
      (m) =>
        m.id === current?.id ||
        !hiddenModels.includes(displayFingerprint(m.id)),
    )
    .sort(
      (a, b) =>
        Number(favoriteModels.includes(displayFingerprint(b.id))) -
        Number(favoriteModels.includes(displayFingerprint(a.id))),
    );
  const sources = composerModelSources(availableModels, providers, {
    codex: t("codex"),
    claude: t("agentClaude"),
    other: t("otherModels"),
  });
  const activeSource = sources.find((item) => item.id === sourceId);
  const effort = displayed?.effort;
  const intensity = effort && current ? current.efforts.indexOf(effort) + 1 : 0;
  const search = displayKey(query);
  const visible = search
    ? availableModels.filter((m) =>
        displayKey(`${m.name} ${m.id}`).includes(search),
      )
    : availableModels;
  const filtered = activeSource
    ? visible.filter((model) => activeSource?.modelIds.includes(model.id))
    : visible;
  const title =
    lockedName ??
    current?.name ??
    displayed?.id ??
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
        onOpenChange={(next) => (next ? setOpen(true) : close())}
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
          <span>{title}</span>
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
              <Button
                type="button"
                className="model-source-option model-source-all"
                aria-label={t("allModels")}
                title={t("allModels")}
                aria-pressed={!activeSource}
                onClick={() => setSourceId("all")}
              >
                <Icon name="star" size={20} />
              </Button>
              <span className="model-source-divider" />
              <div className="model-source-list">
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
                    form=""
                    className="model-picker-search"
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("searchModels")}
                    aria-label={t("searchModels")}
                  />
                </label>
                {connection && (
                  <div className="model-runtime">
                    <span>
                      {runtimeChoice?.claude
                        ? runtimeChoice.agent === "Gemini CLI"
                          ? t("providerGemini")
                          : t("providerClaude")
                        : transportLabel(t, connection.transport)}
                    </span>
                    {runtimeChoice?.toggle && (
                      <Button
                        type="button"
                        onClick={() => {
                          runtimeChoice.toggle?.();
                          close();
                        }}
                      >
                        {runtimeChoice.claude
                          ? t(
                              runtimeChoice.agent === "Gemini CLI"
                                ? "geminiDisable"
                                : "claudeDisable",
                            )
                          : t(
                              runtimeChoice.agent === "Gemini CLI"
                                ? "geminiEnable"
                                : "claudeEnable",
                            )}
                      </Button>
                    )}
                  </div>
                )}
                <div className="model-list">
                  {canFollow && !activeSource && (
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
                  {!filtered.length && !(canFollow && !activeSource) && (
                    <p>
                      {t(models.length ? "noModelsMatch" : "modelsUnavailable")}
                    </p>
                  )}
                  {filtered.map((model) => (
                    <Button
                      className="model-picker-option"
                      type="button"
                      key={model.id}
                      title={model.id}
                      aria-label={model.name}
                      aria-pressed={model === current}
                      onClick={() => {
                        choose(pickerSelection(model, displayed));
                        close();
                      }}
                    >
                      <span className="model-picker-option-name">
                        {model.name}
                      </span>
                      <AgentMark
                        kind={markForModelRef(model.id, providers)}
                        size={17}
                      />
                      {model === current && <Icon name="check" size={15} />}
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
