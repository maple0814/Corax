import type { LocalProviderInfo } from "@corax/protocol";
import { AgentMark } from "../../components/AgentMark.js";
import { Icon } from "../../components/Icon.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { CodexAuthPanel } from "./CodexAuthPanel.js";
import { ModelCount, ProviderModels } from "./ProviderModels.js";
import type { ProviderProps } from "./provider-view.js";

export function AgentConnectionCatalog({
  t,
  local,
  agentAuth,
  agentAuthScope,
  agentAuthLocked,
}: Pick<
  ProviderProps,
  "t" | "agentAuth" | "agentAuthScope" | "agentAuthLocked"
> & { local: LocalProviderInfo[] }) {
  const codex = local.find((item) => item.id === "codex");
  const gemini = local.find((item) => item.id === "gemini");
  const claude = local.find((item) => item.id === "claude-code");
  return (
    <section
      className="provider-group"
      aria-labelledby="provider-local-heading"
    >
      <h3 id="provider-local-heading">{t("providerLocalAgents")}</h3>
      <div className="provider-list">
        <CodexAuthPanel
          key={agentAuthScope ?? "offline"}
          t={t}
          request={agentAuth}
          locked={agentAuthLocked}
          local={codex}
        />
        <Disclosure className="provider-row">
          <DisclosureTitle>
            <AgentMark kind="claude" size={23} />
            <span className="provider-name">
              <strong>{t("providerClaude")}</strong>
              <small>
                {claude
                  ? t("providerLocalVersion").replace(
                      "{version}",
                      claude.version,
                    )
                  : t("providerLocalNotImported")}
              </small>
            </span>
            {claude && <ModelCount t={t} count={claude.models.length} />}
            <Icon name="right" size={15} />
          </DisclosureTitle>
          <div className="provider-details">
            <p>{t("providerClaudeDescription")}</p>
            {claude && <ProviderModels t={t} models={claude.models} />}
          </div>
        </Disclosure>
        {gemini && (
          <Disclosure className="provider-row">
            <DisclosureTitle>
              <AgentMark kind="gemini" size={23} />
              <span className="provider-name">
                <strong>{gemini.name}</strong>
                <small>{t("providerGeminiLocalStatus")}</small>
              </span>
              <ModelCount t={t} count={gemini.models.length} />
              <Icon name="right" size={15} />
            </DisclosureTitle>
            <div className="provider-details">
              <p>{t("providerGeminiLocalDescription")}</p>
              <ProviderModels t={t} models={gemini.models} />
            </div>
          </Disclosure>
        )}
      </div>
    </section>
  );
}
