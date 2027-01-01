import { managedFor } from "@corax/protocol";
import { AuxiliaryModels } from "./AuxiliaryModels.js";
import { discoveryTypes } from "@corax/protocol";
import { extensionPages } from "../extensions/categories.js";
import { useInventory, inventoryKey } from "../extensions/use-inventory.js";
import { remoteModel, remoteAgent } from "@corax/protocol";
import { ModelCapabilities } from "./ModelCapabilities.js";
import { ExtensionHealth } from "../extensions/ExtensionHealth.js";
import { transportLabel } from "../providers/transports.js";
import { displayFingerprint } from "../preferences/model.js";
import { useEffect, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { isRemoteRef, type DeskResult, type Counter } from "@corax/protocol";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { StudioProps } from "./types.js";
export function Insights({
  t,
  call,
  fail,
  manage,
  extension,
  busy,
  profiles,
  providers,
  models,
  controls,
  target,
}: StudioProps) {
  const [usage, meter] = useState<Extract<DeskResult, { kind: "counters" }>>(),
    [failed, markFailed] = useState(false),
    [retry, reload] = useState(0),
    [days, period] = useState(7),
    [query, search] = useState(""),
    [input, costIn] = useState(""),
    [output, costOut] = useState("");
  const page = target.page;
  const { favoriteModels, hiddenModels, disabledDiscovery } =
    controls.preferences;
  const {
    inventory,
    off,
    reload: refresh,
  } = useInventory(page === "extensions" ? call : undefined, disabledDiscovery);
  function toggle(key: "favoriteModels" | "hiddenModels", model: string) {
    const id = displayFingerprint(model);
    const list = controls.preferences[key];
    if (!list.includes(id) && list.length >= 12) return fail("studioLimit");
    controls.update({
      [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
    });
  }
  useEffect(() => {
    let active = true;
    markFailed(false);
    const error = () => {
      if (active) {
        markFailed(true);
        fail("studioFailure");
      }
    };
    if (page === "usage") {
      meter(undefined);
      void call({
        kind: "counters",
        since: days ? Date.now() - days * 86400000 : 0,
      })
        .then((data) => {
          if (active) meter(data);
        })
        .catch(error);
    }
    return () => {
      active = false;
    };
  }, [call, days, page, fail, retry]);
  const match = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const provider = (id: string) =>
    providers?.providers.find((x) => x.id === id);
  const filter = (
    <Input
      placeholder={t("search")}
      aria-label={t("search")}
      value={query}
      onChange={(e) => search(e.target.value)}
    />
  );
  if (failed)
    return (
      <Button
        onClick={() => {
          fail();
          reload((n) => n + 1);
        }}
      >
        {t("studioRefresh")}
      </Button>
    );
  if (page === "extensions")
    return (
      <>
        <small>{t("studioDiscovered")}</small>
        <div className="studio-bar" role="group" aria-label={t("studioManage")}>
          {discoveryTypes.map((type) => (
            <Button key={type} onClick={() => manage(extensionPages[type])}>
              {t(`studio${type}`)}
            </Button>
          ))}
        </div>
        <ExtensionHealth
          api={extension}
          busy={busy}
          t={t}
          refresh={refresh}
          sources={inventory !== "failed" ? inventory?.issues : undefined}
          discovery={
            inventory === "failed"
              ? "failed"
              : inventory?.partial
                ? "partial"
                : undefined
          }
        />
        {off ? (
          <p>{t("extAllOff")}</p>
        ) : inventory === "failed" ? null : !inventory ? (
          <small>{t("studioWorking")}</small>
        ) : (
          <>
            {filter}
            {!inventory.items.some(
              (item) =>
                !controls.preferences.disabledExtensions.includes(
                  inventoryKey(item),
                ),
            ) && <p>{t("studioEmpty")}</p>}
            {inventory.items
              .filter(
                (x) =>
                  !controls.preferences.disabledExtensions.includes(
                    inventoryKey(x),
                  ),
              )
              .filter((x) => match(`${x.name} ${x.agent} ${x.source}`))
              .map((r) => (
                <section key={inventoryKey(r)}>
                  <strong>{r.name}</strong>
                  <small>
                    {r.agent === "Shared" ? t("studioShared") : r.agent} ·{" "}
                    {t(`studio${r.type}`)} · {r.source}
                  </small>
                  <small>
                    {t("studioHost")} ·{" "}
                    {profiles.find(
                      (p) =>
                        p &&
                        (p.runtime === "codex"
                          ? r.agent === "Codex"
                          : p.runtime === "claude"
                            ? r.agent === "Claude Code"
                            : p.runtime === "gemini" &&
                              r.agent === "Gemini CLI"),
                    )?.runtimeVersion ?? t("studioUnknown")}{" "}
                    · {t("studioExtensionBoundary")}
                  </small>
                </section>
              ))}
          </>
        )}
      </>
    );
  if (page === "models")
    return (
      <>
        <small>{t("studioCapabilities")}</small>
        <AuxiliaryModels
          key={providers?.managed?.revision ?? 0}
          t={t}
          call={call}
          providers={providers}
        />
        <strong>{t("studioCatalog")}</strong>
        {filter}
        {models.map((m) => {
          const remote = isRemoteRef(m.id),
            origin = remote ? provider(m.id.slice(7, 43)) : undefined;
          const agent = remoteAgent(m.id);
          const id = remote ? remoteModel(m.id) : m.id,
            route = origin?.modelAgents?.[id],
            settings = origin?.meters?.[id];
          if (!match(m.name + " " + id + " " + (origin?.name ?? "Codex")))
            return null;
          return (
            <section key={m.id}>
              <strong>{m.name}</strong>
              {remote && !agent && (
                <small>
                  {transportLabel(t, origin?.transport)} ·{" "}
                  {route?.agentId ?? t("studioUnknown")}
                </small>
              )}
              <small>
                {t("studioImages")}: {m.images ? "✓" : t("studioUnknown")} ·{" "}
                {t("studioWindow")}:{" "}
                {settings?.manualWindow ??
                  settings?.catalogWindow ??
                  t("studioUnknown")}
              </small>
              <ModelCapabilities
                t={t}
                model={m.id}
                provider={origin}
                local={profiles.find((p) => p?.runtime === "codex")}
                managed={managedFor(providers?.managed, m.id)}
              />
              <div className="studio-bar">
                <Button
                  aria-pressed={favoriteModels.includes(
                    displayFingerprint(m.id),
                  )}
                  onClick={() => toggle("favoriteModels", m.id)}
                >
                  ☆ {t("studioFavorite")}
                </Button>
                <Button onClick={() => toggle("hiddenModels", m.id)}>
                  {t(
                    hiddenModels.includes(displayFingerprint(m.id))
                      ? "studioShow"
                      : "studioHide",
                  )}
                </Button>
              </div>
              {!!m.efforts.length && (
                <small>
                  {t("reasoningEffort")} · {m.efforts.join(" / ")}
                </small>
              )}
            </section>
          );
        })}
      </>
    );
  const groups = new Map<string, Counter>();
  for (const r of usage?.items ?? []) {
    const key = JSON.stringify([r.model, r.provider, r.agent]);
    if (!match(key + " " + (provider(r.provider)?.name ?? ""))) continue;
    const old = groups.get(key);
    if (!old) groups.set(key, { ...r });
    else
      for (const k of ["input", "output", "total"] as const) {
        const a = old[k],
          b = r[k];
        old[k] = a === null || b === null ? null : a + b;
      }
  }
  const values = [...groups.values()];
  const known = values.every((x) => x.total !== null);
  const rate = [input, output].every(
    (x) => x.trim() && Number.isFinite(+x) && +x >= 0,
  );
  return (
    <>
      <small>{t("studioCountHint")}</small>
      <div className="studio-bar">
        <Dropdown
          value={days}
          label={t("studiousage")}
          options={[
            { value: 1, label: t("studioDay") },
            { value: 7, label: t("studioWeek") },
            { value: 30, label: t("studioMonth") },
            { value: 0, label: t("studioAll") },
          ]}
          onChange={period}
        />
        {filter}
      </div>
      {usage?.partial && <small>{t("studioPartial")}</small>}
      {!usage ? (
        <small>{t("studioWorking")}</small>
      ) : !values.length ? (
        <p>{t("studioEmpty")}</p>
      ) : (
        <>
          <strong>
            Token ·{" "}
            {known
              ? values.reduce((n, r) => n + (r.total ?? 0), 0).toLocaleString()
              : t("studioUnknown")}
          </strong>
          <small>
            {t("studioPrice")} · {t("studioSameRate")}
          </small>
          <div className="studio-bar">
            <Input
              aria-label={t("studioInput")}
              placeholder={t("studioInput")}
              type="number"
              min="0"
              value={input}
              onChange={(e) => costIn(e.target.value)}
            />
            <Input
              aria-label={t("studioOutput")}
              type="number"
              min="0"
              placeholder={t("studioOutput")}
              value={output}
              onChange={(e) => costOut(e.target.value)}
            />
          </div>
          {values.map((r, i) => (
            <section key={i}>
              <strong>
                {r.model || t("studioUnknown")} ·{" "}
                {r.total ?? t("studioUnknown")}
              </strong>
              <small>
                {r.agent || t("studioUnknown")} ·{" "}
                {provider(r.provider)?.name || r.provider || t("studioUnknown")}{" "}
                · {new Date(r.at).toLocaleString()}
              </small>
              <div>
                {t("studioInput")} {r.input ?? "—"} · {t("studioOutput")}{" "}
                {r.output ?? "—"}
              </div>
              <small>
                {t("studioCost")} ·{" "}
                {rate && r.input !== null && r.output !== null
                  ? ((+input * r.input + +output * r.output) / 1e6).toFixed(6)
                  : "—"}
              </small>
            </section>
          ))}
        </>
      )}
    </>
  );
}
