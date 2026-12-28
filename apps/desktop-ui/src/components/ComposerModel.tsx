import { Popover } from "@base-ui/react/popover";
import { FloatingPanel } from "./ui/FloatingPanel.js";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { PreferencesContext } from "../features/preferences/runtime.js";
import { displayKey } from "../features/providers/model-label.js";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import type { ModelOption, ModelSelection } from "@corax/protocol";
import type { Localized } from "../app/workbench.js";
import { Icon } from "./Icon.js";
import { AgentMark } from "./AgentMark.js";
import type { ProviderSettings } from "@corax/protocol";
import { markForModelRef } from "../features/providers/agent-identity.js";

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
}: Props) {
  const {
    appearance: { effortDisplay },
  } = useContext(PreferencesContext);
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const current = models.find((m) => m.id === displayed?.id);
  const effort = displayed?.effort;
  const intensity = effort && current ? current.efforts.indexOf(effort) + 1 : 0;
  const search = displayKey(query);
  const visible = search
    ? models.filter((m) => displayKey(`${m.name} ${m.id}`).includes(search))
    : models;
  const title =
    lockedName ??
    current?.name ??
    displayed?.id ??
    t(unassigned ? "chooseModel" : "codexModel");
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
          type="button"
          disabled={disabled || !!lockedName}
          aria-label={`${t("model")}: ${hint}${!lockedName && effort ? ` · ${t("reasoningEffort")}: ${effort}` : ""}`}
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
              <div className="model-list">
                {canFollow && (
                  <Button
                    type="button"
                    className="model-picker-option"
                    onClick={() => {
                      choose();
                      close();
                    }}
                  >
                    <span>{t(followLabel)}</span>
                  </Button>
                )}
                {!visible.length && (
                  <p>
                    {t(models.length ? "noModelsMatch" : "modelsUnavailable")}
                  </p>
                )}
                {visible.map((model) => (
                  <Button
                    className="model-picker-option"
                    type="button"
                    key={model.id}
                    title={model.id}
                    aria-pressed={model === current}
                    onClick={() => {
                      const next =
                        model === current &&
                        effort &&
                        model.efforts.includes(effort)
                          ? effort
                          : model.defaultEffort;
                      choose({
                        id: model.id,
                        ...(next ? { effort: next } : {}),
                      });
                      close();
                    }}
                  >
                    <AgentMark
                      kind={markForModelRef(model.id, providers)}
                      size={16}
                    />
                    <span>{model.name}</span>
                    {model === current && <Icon name="check" size={15} />}
                  </Button>
                ))}
              </div>
            </div>
            {!!current?.efforts.length && (
              <div className="model-effort-options">
                <strong>{t("reasoningEffort")}</strong>
                {current.efforts.map((value) => (
                  <Button
                    type="button"
                    aria-pressed={value === effort}
                    key={value}
                    onClick={() => {
                      choose({ id: current.id, effort: value });
                      close();
                    }}
                  >
                    {value}
                    {current.defaultEffort === value && (
                      <small>{t("modelDefault")}</small>
                    )}
                    {value === effort && <Icon name="check" size={14} />}
                  </Button>
                ))}
              </div>
            )}
          </FloatingPanel>
        )}
      </Popover.Root>
    </div>
  );
}
