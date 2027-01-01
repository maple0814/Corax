import { useEffect, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import {
  probeAgents,
  type ProviderInfo,
  type RoutingCommand,
} from "@corax/protocol";
import { CheckboxControl } from "../../components/ui/CheckboxControl.js";
import { AgentMark } from "../../components/AgentMark.js";
import { markForAgent } from "./agent-identity.js";
import { Icon } from "../../components/Icon.js";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
import type { RunProvider } from "./provider-view.js";
import "./model-checks.css";

import { statusKeys } from "./check-status.js";
const names = {
  codex: "Codex",
  "claude-code": "Claude Code",
  gemini: "Gemini CLI",
  antigravity: "Antigravity CLI",
  "grok-build": "Grok Build",
};
const protocols = {
  codex: "Responses",
  "claude-code": "Messages",
  gemini: "GenerateContent",
  antigravity: "GenerateContent",
  "grok-build": "Responses",
};
type Props = Localized & {
  provider: ProviderInfo;
  run: RunProvider;
  busy: boolean;
  error?: TranslationKey;
  done?: () => void;
};
export function ModelChecks({ t, provider, run, busy, error, done }: Props) {
  const { models, routing, id } = provider;
  const checks = routing?.checks ?? [];
  const existing = new Map(checks.map((c) => [c.model, c]));
  // Only store explicit edits. A new check from the station editor must never be mistaken for a removal.
  const [edits, setEdits] = useState(new Map<string, boolean>());
  const picked = (model: string) =>
    edits.get(model) ??
    (existing.has(model) && existing.get(model)?.status !== "retired");
  const [retest, setRetest] = useState(new Set<string>());
  const [query, setQuery] = useState("");
  const [progress, setProgress] = useState<{
    queue: string[];
    index: number;
  }>();
  const current = useRef<RoutingCommand | undefined>(undefined);
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true;
      const cmd = current.current;
      if (cmd?.action === "check-model")
        void run({ type: "provider.manage", ...cmd, action: "cancel-check" });
    },
    [id],
  );
  const selected = models.filter((m) => picked(m));
  const pending = selected.filter(
    (model) =>
      !existing.has(model) ||
      existing.get(model)?.status === "retired" ||
      retest.has(model),
  );
  const removed = checks
    .filter((c) => models.includes(c.model) && edits.get(c.model) === false)
    .map((c) => c.model);
  const visible = [
    ...models,
    ...checks.filter((c) => !models.includes(c.model)).map((c) => c.model),
  ].filter((m) => m.toLowerCase().includes(query.trim().toLowerCase()));
  const agents = probeAgents(provider.transport);
  const disabled = busy || !!progress;
  function pick(model: string, checked: boolean) {
    setEdits((prev) => new Map(prev).set(model, checked));
    if (!checked && retest.has(model)) {
      const next = new Set(retest);
      next.delete(model);
      setRetest(next);
    }
  }
  async function submit() {
    if (disabled || current.current || !routing) return;
    stop.current = false;
    const queue = [...removed, ...pending];
    try {
      for (const [index, model] of queue.entries()) {
        if (stop.current) break;
        const action = removed.includes(model) ? "remove-model" : "check-model";
        const cmd: RoutingCommand = {
          action,
          id,
          model,
          revision: routing.revision,
          version: 1,
          requestId: crypto.randomUUID(),
        };
        current.current = cmd;
        setProgress({ queue, index });
        if (!(await run({ type: "provider.manage", ...cmd }))) break;
        setEdits((previous) => {
          const next = new Map(previous);
          next.delete(model);
          return next;
        });
        setRetest((previous) => {
          const next = new Set(previous);
          next.delete(model);
          return next;
        });
      }
    } finally {
      current.current = undefined;
      setProgress(undefined);
    }
  }
  const count = (
    key: "routeCount" | "routeProgress",
    n: number,
    total: number,
  ) => t(key).replace("{n}", String(n)).replace("{total}", String(total));
  return (
    <section className="model-checks" aria-label={t("routeSelect")}>
      <div className="check-header">
        <strong>{t("routeSelect")}</strong>
        <small role="status">
          {progress
            ? count("routeProgress", progress.index + 1, progress.queue.length)
            : count("routeCount", selected.length, models.length)}
        </small>
      </div>
      <label className="check-search">
        <Icon name="search" size={15} />
        <Input
          type="search"
          value={query}
          placeholder={t("searchModels")}
          aria-label={t("searchModels")}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="check-list">
        {visible.map((model) => {
          const item = existing.get(model);
          const retired = !models.includes(model);
          const index = progress?.queue.indexOf(model) ?? -1;
          const queued = progress && index >= progress.index;
          const selectedNow = picked(model) && !retired;
          const status = queued
            ? index === progress.index
              ? "routeChecking"
              : "routeQueue"
            : retest.has(model)
              ? "routePending"
              : item
                ? statusKeys[item.status]
                : selectedNow
                  ? "routePending"
                  : undefined;
          const label =
            status === "routeConnected"
              ? item?.agents
                  .map((a) =>
                    routing?.available && !routing.available.includes(a)
                      ? names[a] + " · " + t("routeMissingCli")
                      : names[a],
                  )
                  .join(" · ")
              : status
                ? t(status)
                : t("refreshUnchecked");
          return (
            <div className="check-row" key={model} data-checked={selectedNow}>
              <label>
                <CheckboxControl
                  disabled={disabled || retired}
                  checked={selectedNow}
                  onCheckedChange={(v) => pick(model, v)}
                  aria-label={model}
                />
                <span title={model}>{model}</span>
              </label>
              <small title={label} data-status={status}>
                {status === "routeConnected" &&
                  item?.agents.map((agent) => (
                    <AgentMark
                      key={agent}
                      kind={markForAgent(agent)}
                      size={14}
                    />
                  ))}
                {label}
              </small>
              {item && !retired && !queued && (
                <Button
                  type="button"
                  disabled={disabled}
                  aria-pressed={retest.has(model)}
                  title={t("routeRetry")}
                  aria-label={t("routeRetry") + " " + model}
                  onClick={() => {
                    pick(model, true);
                    setRetest((previous) => {
                      const next = new Set(previous);
                      if (next.has(model)) next.delete(model);
                      else next.add(model);
                      return next;
                    });
                  }}
                >
                  <Icon name="reconnect" size={13} />
                </Button>
              )}
            </div>
          );
        })}
        {!visible.length && <p>{t("noModelsMatch")}</p>}
      </div>
      {error && <small role="alert">{t(error)}</small>}
      {!agents.length ? (
        <small>{t("routeNotSupported")}</small>
      ) : (
        pending.length > 0 && (
          <small className="check-preview">
            <span>
              {t("routePending")} · {pending.join(", ")}
            </span>
            {t("routeFee")
              .replace("{site}", provider.name)
              .replace("{types}", agents.map((a) => protocols[a]).join(" / "))
              .replace("{n}", String(pending.length * agents.length))}
          </small>
        )
      )}
      {!!removed.length && (
        <small>
          {t("refreshRemove")} · {removed.join("、")}
        </small>
      )}
      <div className="check-actions">
        <Button
          type="button"
          disabled={disabled}
          onClick={() =>
            void run({ type: "provider.manage", action: "refresh", id })
          }
        >
          {t("providerRefresh")}
        </Button>
        {progress ? (
          <Button
            type="button"
            onClick={() => {
              stop.current = true;
              const cmd = current.current;
              if (cmd?.action === "check-model")
                void run({
                  type: "provider.manage",
                  ...cmd,
                  action: "cancel-check",
                });
            }}
          >
            {t("routeCancel")}
          </Button>
        ) : pending.length || removed.length ? (
          <Button
            className="provider-primary"
            disabled={busy || (!agents.length && !!pending.length)}
            type="button"
            onClick={() => void submit()}
          >
            {pending.length
              ? t("routeStart").replace("{n}", String(pending.length))
              : t("providerSaveChanges")}
          </Button>
        ) : done ? (
          <Button
            className="provider-primary"
            type="button"
            disabled={busy}
            onClick={done}
          >
            {t("routeDone")}
          </Button>
        ) : (
          <Button className="provider-primary" type="button" disabled>
            {t("routeStart").replace("{n}", "0")}
          </Button>
        )}
      </div>
    </section>
  );
}
