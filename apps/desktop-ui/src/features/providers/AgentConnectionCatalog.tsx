import { Button } from "@base-ui/react/button";
import type { Localized } from "../../app/workbench.js";
import { AgentMark } from "../../components/AgentMark.js";
import type { TranslationKey } from "../../i18n/index.js";
import type { AgentMarkKind } from "./agent-identity.js";

type AgentCard = {
  kind: Extract<AgentMarkKind, "codex" | "claude" | "deepseek" | "glm">;
  title: TranslationKey;
  description: TranslationKey;
  status: TranslationKey;
  state: "ready" | "planned";
  activeMode?: "oauth" | "api";
};

export type AgentConnectionChoice =
  "codex" | "claude" | "deepseek" | "glm" | "generic";

const agentCards: readonly AgentCard[] = [
  {
    kind: "codex",
    title: "providerCodex",
    description: "providerCodexDescription",
    status: "providerAgentReady",
    state: "ready",
    activeMode: "oauth",
  },
  {
    kind: "claude",
    title: "providerClaude",
    description: "providerClaudeDescription",
    status: "providerAgentPlanned",
    state: "planned",
  },
  {
    kind: "deepseek",
    title: "providerDeepSeek",
    description: "providerDeepSeekDescription",
    status: "providerAgentApiRoute",
    state: "ready",
    activeMode: "api",
  },
  {
    kind: "glm",
    title: "providerGlm",
    description: "providerGlmDescription",
    status: "providerAgentApiRoute",
    state: "ready",
    activeMode: "api",
  },
];

export function AgentConnectionCatalog({
  t,
  selected,
  onSelect,
  disabled,
}: Localized & {
  selected: AgentConnectionChoice;
  onSelect: (choice: AgentConnectionChoice) => void;
  disabled?: boolean;
}) {
  return (
    <section
      className="provider-catalog"
      aria-labelledby="provider-catalog-title"
    >
      <div className="provider-catalog-heading">
        <div>
          <h3 id="provider-catalog-title">{t("providerAgentConnections")}</h3>
          <p>{t("providerAgentConnectionsHint")}</p>
        </div>
        <span className="provider-catalog-count">
          {t("providerAgentChooseHint")}
        </span>
      </div>
      <div className="provider-agent-grid">
        {agentCards.map((agent) => (
          <Button
            key={agent.kind}
            type="button"
            className={`provider-agent-card provider-agent-card-${agent.state}`}
            aria-label={t(agent.title)}
            aria-pressed={selected === agent.kind}
            disabled={disabled}
            onClick={() => onSelect(agent.kind)}
          >
            <div className="provider-agent-card-heading">
              <span className="provider-agent-icon">
                <AgentMark kind={agent.kind} size={25} />
              </span>
              <div>
                <strong>{t(agent.title)}</strong>
                <span className="provider-agent-card-status">
                  <span
                    className={`provider-agent-status-dot provider-agent-status-${agent.state}`}
                    aria-hidden="true"
                  />
                  {t(agent.status)}
                </span>
              </div>
            </div>
            <div
              className="provider-agent-modes"
              aria-label={t("providerAuthModes")}
            >
              <span
                className={`provider-agent-mode ${agent.activeMode === "oauth" ? "provider-agent-mode-active" : "provider-agent-mode-muted"}`}
              >
                {t(
                  agent.activeMode === "oauth"
                    ? "providerModeOAuth"
                    : "providerModeOAuthUnavailable",
                )}
              </span>
              <span
                className={`provider-agent-mode ${agent.activeMode === "api" ? "provider-agent-mode-active" : "provider-agent-mode-muted"}`}
              >
                {t("providerModeApi")}
              </span>
            </div>
            <p>{t(agent.description)}</p>
          </Button>
        ))}
        <Button
          type="button"
          className="provider-agent-card provider-agent-card-generic"
          aria-label={t("providerGeneric")}
          aria-pressed={selected === "generic"}
          disabled={disabled}
          onClick={() => onSelect("generic")}
        >
          <div className="provider-agent-card-heading">
            <span className="provider-agent-icon">
              <AgentMark kind="api" size={25} />
            </span>
            <div>
              <strong>{t("providerGeneric")}</strong>
              <span className="provider-agent-card-status">
                <span
                  className="provider-agent-status-dot provider-agent-status-ready"
                  aria-hidden="true"
                />
                {t("providerAgentReady")}
              </span>
            </div>
          </div>
          <div
            className="provider-agent-modes"
            aria-label={t("providerAuthModes")}
          >
            <span className="provider-agent-mode provider-agent-mode-active">
              {t("providerModeApi")}
            </span>
            <span className="provider-agent-mode provider-agent-mode-muted">
              {t("providerModeOAuthUnavailable")}
            </span>
          </div>
          <p>{t("providerGenericDescription")}</p>
          <span className="provider-agent-action">
            {t("providerAddGenericAction")}
          </span>
        </Button>
      </div>
    </section>
  );
}
