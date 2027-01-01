import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import {
  providerTargets,
  runtimeNames,
  remoteModel,
  type LocalProviderInfo,
  type CliAgent,
} from "@corax/protocol";
import { AgentMark } from "../../components/AgentMark.js";
import { Icon } from "../../components/Icon.js";
import { ModelCapabilities } from "../studio/ModelCapabilities.js";
import { releaseStatus, products } from "../updates/version.js";
import { ReleaseButton, useUpdates } from "../updates/Updates.js";
import { markForAgent } from "./agent-identity.js";
import { providerLabel } from "./model-label.js";
import { CodexAuthPanel } from "./CodexAuthPanel.js";
import { ProviderModels } from "./ProviderModels.js";
import type { ProviderProps } from "./provider-view.js";

export type CatalogSelection = {
  agent?: CliAgent;
  filter?: "refreshAll" | "refreshInstalled" | "refreshNew";
  station?: string;
};
export function AgentConnectionCatalog({
  t,
  providers,
  local,
  agentAuth,
  agentAuthScope,
  agentAuthLocked,
  selection,
  select,
  openStation,
}: ProviderProps & {
  local: LocalProviderInfo[];
  selection: CatalogSelection;
  select: (next: CatalogSelection) => void;
  openStation: (id?: string) => void;
}) {
  const { items, checked } = useUpdates();
  const filter = selection.filter ?? "refreshAll";
  const agents = products.filter((product) => product !== "corax");
  const lists = {
    refreshAll: agents,
    refreshInstalled: agents.filter((id) => items[id]?.installed),
    refreshNew: agents.filter(
      (id) => releaseStatus(items[id]) === "refreshNew",
    ),
  };
  return (
    <section className="agent-catalog">
      <div className="catalog-tabs">
        {(["refreshAll", "refreshInstalled", "refreshNew"] as const).map(
          (key) => (
            <Button
              key={key}
              aria-pressed={filter === key}
              onClick={() => select({ ...selection, filter: key })}
            >
              {t(key)} {lists[key].length}
            </Button>
          ),
        )}
        {checked && (
          <small>
            {t("refreshLast")} {new Date(checked).toLocaleTimeString()}
          </small>
        )}
      </div>
      {lists[filter].map((id) => {
        const item = items[id];
        const source = local.find((p) => p.id === id);
        const destinations =
          providers?.providers.flatMap((provider) =>
            providerTargets(provider)
              .filter((target) => target.agent === id)
              .map((target) => ({ ...target, provider })),
          ) ?? [];
        const sites = [...new Set(destinations.map((d) => d.provider))];
        const selected = destinations.find((d) => d.ref === providers?.main);
        const expanded = selection.agent === id;
        const configured = source || destinations.length > 0;
        const state = item?.installed
          ? configured
            ? "refreshReady"
            : "refreshSetup"
          : releaseStatus(item);
        return (
          <article key={id} data-expanded={expanded}>
            <div className="agent-summary">
              <Button
                data-agent={id}
                aria-expanded={expanded}
                onClick={() =>
                  select({ ...selection, agent: expanded ? undefined : id })
                }
              >
                <AgentMark kind={markForAgent(id)} size={23} />
                <span>
                  <strong>{runtimeNames[id]}</strong>
                  <small>
                    {sites
                      .map((p) => providerLabel(p, providers!))
                      .join(" · ") ||
                      source?.name ||
                      "—"}
                  </small>
                </span>
                <span>{item?.current ?? "—"}</span>
                <span data-state={state}>{t(state)}</span>
                <Icon name={expanded ? "chevron" : "right"} size={14} />
              </Button>
              {releaseStatus(item) === "refreshNew" && (
                <ReleaseButton product={id} t={t} />
              )}
            </div>
            {expanded && (
              <div className="agent-extra">
                <div className="provider-actions">
                  {sites.map((site) => (
                    <Button key={site.id} onClick={() => openStation(site.id)}>
                      {providerLabel(site, providers!)}{" "}
                      <Icon name="right" size={14} />
                    </Button>
                  ))}
                  <Button onClick={() => openStation(sites[0]?.id)}>
                    {t("refreshManage")}
                  </Button>
                  {releaseStatus(item) !== "refreshNew" && (
                    <ReleaseButton t={t} product={id} />
                  )}
                </div>
                {id === "codex" &&
                  providers?.main === "codex" &&
                  providers.nativeModel && (
                    <p>
                      {t("refreshDefault")} · {providers.nativeModel}
                    </p>
                  )}
                {selected && (
                  <p>
                    {t("refreshDefault")} · {remoteModel(selected.ref)} ·{" "}
                    {selected.provider.name}
                  </p>
                )}
                {destinations.length > 0 && (
                  <Disclosure>
                    <DisclosureTitle>{t("studioMatrix")}</DisclosureTitle>
                    {destinations.map((target) => (
                      <Disclosure key={target.ref}>
                        <DisclosureTitle>
                          {target.model} · {target.provider.name}
                        </DisclosureTitle>
                        <ModelCapabilities
                          t={t}
                          model={target.ref}
                          provider={target.provider}
                        />
                      </Disclosure>
                    ))}
                  </Disclosure>
                )}
                {id === "codex" ? (
                  <CodexAuthPanel
                    key={agentAuthScope ?? "offline"}
                    t={t}
                    request={agentAuth}
                    locked={agentAuthLocked}
                    local={source}
                  />
                ) : (
                  source && <ProviderModels t={t} models={source.models} />
                )}
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
