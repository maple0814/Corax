import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useState, useMemo } from "react";
import type { Localized } from "../../app/workbench.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { Icon } from "../../components/Icon.js";
import { AgentMark } from "../../components/AgentMark.js";
import { agentOptions } from "../providers/ProviderModels.js";
import { markForAgent } from "../providers/agent-identity.js";
import { displayKey } from "../providers/model-label.js";
import { choices, type DefaultChoice } from "./models.js";
import type { ConnectedApi, Onboarding } from "./use-onboarding.js";
type Props = Localized & { api: ConnectedApi; flow: Onboarding };
function ModelList({
  items,
  t,
  selected,
  choose,
  api,
}: Omit<Props, "flow"> & {
  items: DefaultChoice[];
  selected?: string;
  choose: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(40);
  const term = displayKey(query);
  const options = agentOptions(t);
  const groups = options.map((option) => ({
    ...option,
    rows: items.filter(
      (row) =>
        row.agent === option.value &&
        displayKey(row.model + " " + row.source + " " + option.label).includes(
          term,
        ),
    ),
  }));
  const visible = new Set(
    groups.flatMap((group) => group.rows).slice(0, limit),
  );
  return (
    <div className="setup-catalog">
      <label className="provider-search">
        <Icon name="search" size={16} />
        <Input
          type="search"
          value={query}
          placeholder={t("searchModels")}
          aria-label={t("searchModels")}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(40);
          }}
        />
      </label>
      <div className="setup-list" key={term}>
        {!visible.size && <p role="status">{t("noModelsMatch")}</p>}
        {groups.map(({ label, value, rows }) => {
          const shown = rows.filter((item) => visible.has(item));
          return (
            shown.length > 0 && (
              <section key={value}>
                <h2>
                  <AgentMark kind={markForAgent(value)} size={17} />
                  {label}
                </h2>
                {shown.map(({ id, model, source }) => (
                  <Button
                    key={id}
                    type="button"
                    aria-pressed={selected === id}
                    className="setup-model"
                    disabled={api.providerBusy}
                    onClick={() => choose(id)}
                  >
                    <span className="setup-radio" />
                    <span>{model}</span>
                    <small>{source}</small>
                  </Button>
                ))}
              </section>
            )
          );
        })}
        {groups.reduce((total, g) => total + g.rows.length, 0) > limit && (
          <Button
            type="button"
            className="setup-link"
            onClick={() => setLimit((n) => n + 40)}
          >
            {t("providerMoreModels")}
          </Button>
        )}
      </div>
    </div>
  );
}
export function ModelStep({ api, flow, t }: Props) {
  const settings = api.providers;
  const items = useMemo(() => choices(settings), [settings]);
  const [id, choose] = useState(
    settings.nativeModel ??
      settings.main ??
      (items.length === 1 ? items[0]?.id : undefined),
  );
  const selected = items.find((row) => row.id === id);
  const [attempted, setAttempted] = useState(false);
  const finish = async () => {
    if (!selected || api.providerBusy) return;
    setAttempted(true);
    const ok = await api.manageProvider({
      type: "provider.manage",
      action: "main",
      ...(selected.providerId
        ? { main: selected.id }
        : { main: "codex", nativeModel: selected.model }),
    });
    if (ok) flow.complete();
  };
  if (!items.length)
    return (
      <>
        <p role="status">{t("setupLocalOnly")}</p>
        <Button
          type="button"
          className="setup-primary"
          onClick={() => flow.go("api")}
        >
          {t("setupInstead")}
        </Button>
      </>
    );
  return (
    <>
      <ModelList items={items} t={t} selected={id} choose={choose} api={api} />
      {selected && (
        <div className="setup-chosen">
          <span>{selected.model}</span>
          {selected.providerId ? (
            <Dropdown
              label={t("providerModelAgent")}
              options={agentOptions(t)}
              value={selected.agent}
              disabled={api.providerBusy}
              onChange={(agentId) => {
                if (selected.providerId) {
                  setAttempted(true);
                  void api.manageProvider({
                    type: "provider.manage",
                    action: "classify",
                    id: selected.providerId,
                    model: selected.model,
                    agentId,
                  });
                }
              }}
            />
          ) : (
            <small>{t("setupNativeHint")}</small>
          )}
        </div>
      )}
      {attempted && api.providerError && (
        <p role="alert">{t(api.providerError)}</p>
      )}
      <Button
        type="button"
        className="setup-primary"
        disabled={!selected || api.providerBusy}
        onClick={() => void finish()}
      >
        {t(api.providerBusy ? "providerSaving" : "setupFinish")}
        <Icon name="right" size={14} />
      </Button>
    </>
  );
}
