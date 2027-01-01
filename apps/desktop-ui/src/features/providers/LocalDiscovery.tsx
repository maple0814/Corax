import { runtimeNames } from "@corax/protocol";
import { StationSources } from "./StationSources.js";
import type { RefObject } from "react";
import { useEffect, useState } from "react";
import { Button } from "@base-ui/react/button";
import { type ProviderDiscovery, type ModelAgentId } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import { ProviderMark } from "./ProviderModels.js";
import type { RunProvider } from "./provider-view.js";
import { markForAgent } from "./agent-identity.js";
import { groupsFor } from "./local-discovery-groups.js";
export function LocalDiscovery({
  t,
  discovery,
  settings,
  choose,
  disabled,
  run,
  close,
  returnTo,
  error,
}: Localized & {
  settings?: import("@corax/protocol").ProviderSettings;
  choose: (item: import("@corax/protocol").StationSource) => void;
  discovery: ProviderDiscovery;
  disabled: boolean;
  run: RunProvider;
  close: () => void;
  returnTo: RefObject<HTMLButtonElement | null>;
  error?: TranslationKey;
}) {
  const groups = groupsFor(discovery);
  const [selectedAgent, setSelectedAgent] = useState<ModelAgentId>(
    groups.find(([, rows]) => rows.length)?.[0] ?? "unknown",
  );
  useEffect(() => {
    if (!groups.some(([agent]) => agent === selectedAgent))
      setSelectedAgent(groups[0]?.[0] ?? "unknown");
  }, [groups, selectedAgent]);
  const active = groups.find(([agent]) => agent === selectedAgent);
  return (
    <Modal
      open
      label={t("providerDiscoveryTitle")}
      className="provider-modal provider-discovery-modal"
      onDismiss={close}
      finalFocus={returnTo}
    >
      <header className="provider-modal-header">
        <div>
          <h2>{t("providerDiscoveryTitle")}</h2>
          <p>{t("providerDiscoveryHint")}</p>
        </div>
        <Button
          type="button"
          className="provider-modal-close"
          aria-label={t("close")}
          onClick={close}
        >
          <Icon name="close" />
        </Button>
      </header>
      <StationSources
        stations={discovery.stations}
        settings={settings}
        t={t}
        choose={choose}
        disabled={disabled}
      />
      <div className="provider-local-sources">
        {discovery.acp?.map((item) => (
          <span key={item.runtime}>
            <ProviderMark
              kind={item.runtime === "antigravity" ? "gemini" : "grok"}
              size={17}
            />
            {runtimeNames[item.runtime]} {item.version} ·{" "}
            {t(`acp_${item.status}`).replace(
              "{count}",
              String(item.modelCount ?? 0),
            )}
          </span>
        ))}
        {discovery.candidates.map((item) => (
          <span key={item.id}>
            <ProviderMark
              kind={item.id === "claude-code" ? "claude" : item.id}
              size={17}
            />
            {item.name} · {item.version}
          </span>
        ))}
      </div>
      <div className="local-discovery-layout">
        <nav
          className="local-discovery-tabs"
          aria-label={t("providerDiscoveryAgents")}
        >
          {groups.map(([agent, models]) => (
            <Button
              key={agent}
              type="button"
              role="tab"
              aria-selected={selectedAgent === agent}
              aria-controls={`local-discovery-panel-${agent}`}
              aria-label={`${agentLabel(t, agent)} · ${models.length}`}
              title={agentLabel(t, agent)}
              className={selectedAgent === agent ? "is-active" : undefined}
              onClick={() => setSelectedAgent(agent)}
            >
              <ProviderMark kind={markForAgent(agent)} size={19} />
              <span className="local-discovery-tab-count">{models.length}</span>
            </Button>
          ))}
        </nav>
        <section
          id={`local-discovery-panel-${selectedAgent}`}
          className="local-discovery-panel"
          role="tabpanel"
          aria-label={
            active ? agentLabel(t, active[0]) : t("providerAgentUnknown")
          }
        >
          {active && (
            <ul>
              {active[1].map((model) => (
                <li key={model.id}>
                  <code>{model.id}</code>
                  <small>{model.source}</small>
                </li>
              ))}
            </ul>
          )}
          {!active?.[1].length && (
            <p className="local-discovery-empty">
              {t("providerDiscoveryNoModels")}
            </p>
          )}
        </section>
      </div>
      {error && <p role="alert">{t(error)}</p>}
      <footer className="provider-discovery-actions">
        <Button type="button" onClick={close}>
          {t("providerDiscoveryCancel")}
        </Button>
        <Button
          type="button"
          className="provider-primary"
          disabled={disabled || !discovery.candidates.length}
          onClick={async () => {
            if (
              await run(
                {
                  type: "provider.manage",
                  action: "import-local",
                  discoveryId: discovery.discoveryId,
                },
                "providerDiscoveryImported",
              )
            )
              close();
          }}
        >
          {t("providerDiscoveryImport")}
        </Button>
      </footer>
    </Modal>
  );
}

function agentLabel(t: Localized["t"], agent: ModelAgentId) {
  if (agent === "codex") return t("providerAgentCodex");
  if (agent === "claude-code") return t("providerAgentClaude");
  if (agent === "deepseek") return t("providerAgentDeepSeek");
  if (agent === "kimi") return t("providerAgentKimi");
  if (agent === "glm") return t("providerAgentGlm");
  if (agent === "gemini") return t("providerAgentGemini");
  if (agent === "grok") return t("providerAgentGrok");
  if (agent === "qwen") return t("providerAgentQwen");
  return t("providerAgentUnknown");
}
