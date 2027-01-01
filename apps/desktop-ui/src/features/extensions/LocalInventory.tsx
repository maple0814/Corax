import {
  managedMcpName,
  remoteAgent,
  type ProviderSettings,
  type ProviderCommand,
} from "@corax/protocol";
import "../providers/managed.css";
import { useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { type Discovery, type DiscoveryType } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { AgentMark } from "../../components/AgentMark.js";
import { Icon } from "../../components/Icon.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { CallDesk } from "../composer/desk-client.js";
import { Row, Switch } from "../preferences/Controls.js";
import { hiddenExtensionLimit } from "../preferences/model.js";
import { inventoryKey, useInventory } from "./use-inventory.js";

function Results({
  t,
  items,
  disabledItems,
  toggleItem,
  providers,
  manageProvider,
  busy,
}: Localized &
  ManagedProps & {
    items: Discovery[];
    disabledItems: string[];
    toggleItem: (item: Discovery) => void;
  }) {
  const [selected, choose] = useState("");
  const managed = providers?.managed;
  const profiles =
    managed?.profiles.filter((p) => remoteAgent(p.target) === "codex") ?? [];
  const profile = profiles.find((p) => p.id === selected);
  const [failed, fail] = useState(false);
  const [query, search] = useState("");
  const [agent, select] = useState("");
  const [origin, selectOrigin] = useState("");
  const [scope, selectScope] = useState("");
  const origins = [...new Set(items.map((item) => item.source))].sort();
  const scopes = [...new Set(items.map((item) => item.scope ?? "unknown"))];
  const atLimit = disabledItems.length >= hiddenExtensionLimit;
  const agents = [...new Set(items.map((item) => item.agent))].sort();
  const source = (name: string) =>
    name === "Shared" ? t("studioShared") : name;
  const filter = agents.includes(agent) ? agent : "";
  const term = query.trim().toLowerCase();
  const rows = items
    .filter(
      (item) =>
        (!filter || item.agent === filter) &&
        (!origin || item.source === origin) &&
        (!scope || (item.scope ?? "unknown") === scope) &&
        [item.name, item.source, item.agent, source(item.agent)].some((value) =>
          value.toLowerCase().includes(term),
        ),
    )
    .sort(
      (a, b) => a.name.localeCompare(b.name) || a.agent.localeCompare(b.agent),
    );
  if (!items.length) return <p role="status">{t("extNone")}</p>;
  return (
    <>
      <div className="extension-filters">
        <div className="settings-model-search">
          <Icon name="search" size={16} />
          <Input
            value={query}
            onChange={(event) => search(event.currentTarget.value)}
            aria-label={t("extSearch")}
            placeholder={t("extSearch")}
          />
          {query && (
            <Button
              type="button"
              aria-label={t("settingsClear")}
              onClick={() => search("")}
            >
              <Icon name="close" size={14} />
            </Button>
          )}
        </div>
        {agents.length > 1 && (
          <Dropdown
            label={t("extFilter")}
            value={filter}
            onChange={select}
            options={[
              { value: "", label: t("extAllAgents") },
              ...agents.map((value) => ({ value, label: source(value) })),
            ]}
          />
        )}
        {origins.length > 1 && (
          <Dropdown
            label={t("extSource")}
            value={origin}
            onChange={selectOrigin}
            options={[
              { value: "", label: t("extAllSources") },
              ...origins.map((value) => ({ value, label: value })),
            ]}
          />
        )}
        {scopes.length > 1 && (
          <Dropdown
            label={t("extScope")}
            value={scope}
            onChange={selectScope}
            options={[
              { value: "", label: t("extAllScopes") },
              ...scopes.map((value) => ({
                value,
                label: t(`extScope_${value}`),
              })),
            ]}
          />
        )}
      </div>
      <div className="managed-extension">
        {profiles.length > 0 &&
          items.some(
            (item) =>
              item.agent === "Codex" &&
              (item.type === "mcp" || item.type === "computer"),
          ) && (
            <Dropdown
              value={profile?.id ?? ""}
              onChange={choose}
              label={t("managedTarget")}
              options={[
                { value: "", label: t("managedDisplay") },
                ...profiles.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          )}
        <p>{t(profile ? "managedOverrides" : "managedHost")}</p>
        {failed && <p role="alert">{t("managedStale")}</p>}
      </div>
      {atLimit && <p role="status">{t("extLimit")}</p>}
      {!rows.length ? (
        <p role="status">{t("extNoMatch")}</p>
      ) : (
        <div className="setting-card extension-results">
          {rows.map((item) => (
            <div className="settings-row" key={inventoryKey(item)}>
              <div>
                <strong>{item.name}</strong>
                <p>
                  {item.source} · {t(`extScope_${item.scope ?? "unknown"}`)}
                  {item.owner && item.owner !== item.agent && (
                    <>
                      {" "}
                      · {t("extOwner")} {source(item.owner)}
                    </>
                  )}
                </p>
              </div>
              <div className="extension-item-control">
                <span>
                  {item.agent === "Codex" || item.agent === "Claude Code" ? (
                    <AgentMark
                      kind={item.agent === "Codex" ? "codex" : "claude"}
                      size={16}
                    />
                  ) : (
                    <Icon name="layers" size={15} />
                  )}
                  {source(item.agent)}
                </span>
                {profile && managed ? (
                  item.agent === "Codex" && managedMcpName(item.name) ? (
                    <Switch
                      label={[
                        t("managedRuntime"),
                        profile.name,
                        item.name,
                        item.source,
                      ].join(" · ")}
                      checked={!profile.disabledMcp.includes(item.name)}
                      disabled={
                        busy ||
                        !manageProvider ||
                        (!profile.disabledMcp.includes(item.name) &&
                          profile.disabledMcp.length >= 32)
                      }
                      onChange={async (enabled) => {
                        const disabledMcp = enabled
                          ? profile.disabledMcp.filter((id) => id !== item.name)
                          : [...profile.disabledMcp, item.name];
                        const settings = {
                          ...managed,
                          profiles: managed.profiles.map((p) =>
                            p.id === profile.id ? { ...p, disabledMcp } : p,
                          ),
                        };
                        fail(
                          !(await manageProvider?.({
                            type: "provider.manage",
                            action: "managed",
                            settings,
                          })),
                        );
                      }}
                    />
                  ) : (
                    <small>{t("managedUnsupported")}</small>
                  )
                ) : (
                  <Switch
                    label={[
                      t("extItemEnabled"),
                      item.name,
                      source(item.agent),
                      item.source,
                    ].join(" · ")}
                    disabled={
                      atLimit && !disabledItems.includes(inventoryKey(item))
                    }
                    checked={!disabledItems.includes(inventoryKey(item))}
                    onChange={() => toggleItem(item)}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

type ManagedProps = {
  providers?: ProviderSettings;
  manageProvider?: (command: ProviderCommand) => Promise<boolean>;
  busy?: boolean;
};
export type DiscoveryProps = Localized &
  ManagedProps & {
    call?: CallDesk;
    disabled: DiscoveryType[];
    update: (types: DiscoveryType[]) => void;
    disabledItems: string[];
    updateItems: (items: string[]) => void;
  };
export function LocalInventory({
  t,
  call,
  type,
  disabled,
  update,
  disabledItems,
  updateItems,
  providers,
  manageProvider,
  busy,
}: DiscoveryProps & { type: DiscoveryType }) {
  const { inventory, off, reload } = useInventory(call, disabled, type);
  const title = t(`extDiscovery_${type}`);
  return (
    <section className="settings-section-panel">
      <div className="extension-heading">
        <h2>
          {t("extLocal")}
          <small>{t("thisDevice")}</small>
        </h2>
        {call && !off && (
          <Button
            type="button"
            className="icon-button"
            disabled={!inventory}
            aria-label={t("studioRefresh")}
            title={t("studioRefresh")}
            onClick={reload}
          >
            <Icon name="reconnect" size={15} />
          </Button>
        )}
      </div>
      <div className="setting-card">
        <Row
          title={title}
          id={`pref-extDiscovery_${type}`}
          hint={t("extLocalHint")}
        >
          <Switch
            label={title}
            checked={!off}
            onChange={(enabled) =>
              update(
                enabled
                  ? disabled.filter((key) => key !== type)
                  : [...disabled, type],
              )
            }
          />
        </Row>
      </div>
      {!off &&
        (!call ? (
          <p>{t("extNoProject")}</p>
        ) : !inventory ? (
          <p role="status">{t("studioWorking")}</p>
        ) : inventory === "failed" ? (
          <p role="alert">{t("extReadFailed")}</p>
        ) : (
          <>
            {inventory.partial && <p role="status">{t("studioPartial")}</p>}
            <Results
              providers={providers}
              manageProvider={manageProvider}
              busy={busy}
              items={inventory.items}
              t={t}
              disabledItems={disabledItems}
              toggleItem={(item) => {
                const key = inventoryKey(item);
                updateItems(
                  disabledItems.includes(key)
                    ? disabledItems.filter((value) => value !== key)
                    : [...disabledItems, key],
                );
              }}
            />
          </>
        ))}
    </section>
  );
}
