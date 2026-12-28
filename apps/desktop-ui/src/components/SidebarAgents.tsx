import { Button } from "@base-ui/react/button";
import { useContext } from "react";
import { activeSidebarAgents } from "../app/sidebar-agents.js";
import type { Localized } from "../app/workbench.js";
import { PreferencesContext } from "../features/preferences/runtime.js";
import type { Instance } from "../features/workbench/agent-projection.js";
import {
  instanceLabel,
  instanceModel,
  instanceStatus,
} from "../features/workbench/instance-label.js";
import type { ProviderSettings } from "@corax/protocol";
import { AgentIdentityBadge } from "./AgentIdentityBadge.js";
import { identityForInstance } from "../features/providers/agent-identity.js";

export type OpenAgent = (item: Instance) => void;

export function SidebarAgents({
  t,
  instances = [],
  connected,
  providers,
  onOpen,
  onDismiss,
}: Localized & {
  instances?: readonly Instance[];
  connected: boolean;
  providers?: ProviderSettings;
  onOpen?: OpenAgent;
  onDismiss?: () => void;
}) {
  const { showNativeChildren } = useContext(PreferencesContext).general;
  const agents = activeSidebarAgents(instances, connected).filter(
    (item) => showNativeChildren || item.role !== "child",
  );
  if (!agents.length) return null;
  return (
    <section
      className="sidebar-agents"
      aria-label={t("runningAgents")}
      aria-live="polite"
    >
      <div className="sidebar-agents-heading">
        <strong>{t("runningAgents")}</strong>
        <span>{agents.length}</span>
      </div>
      {agents.map((agent) => {
        const status = instanceStatus(t, agent, connected);
        const identity = identityForInstance(agent, providers, {
          codex: t("codexModel"),
          claude: t("agentClaude"),
          api: t("apiAgent"),
          unknown: t("agentUnknown"),
        });
        const title = [
          t(`instance_${agent.role}`),
          agent.fact?.stepId,
          agent.firstSeq && `#${agent.firstSeq}`,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <Button
            key={JSON.stringify([agent.key, agent.firstSeq])}
            type="button"
            className="sidebar-agent-row"
            title={t("openAgentMonitor")}
            aria-label={`${instanceLabel(agent, false, t, instances)} · ${status}`}
            disabled={!onOpen || !agent.firstSeq}
            onClick={() => {
              onOpen?.(agent);
              onDismiss?.();
            }}
          >
            <span
              className="sidebar-agent-status"
              data-state={connected ? agent.state : "unknown"}
              aria-hidden="true"
            />
            <span className="sidebar-agent-copy">
              <strong>{title}</strong>
              <small>
                <AgentIdentityBadge identity={identity} /> ·{" "}
                {instanceModel(agent, instances)} · {status}
              </small>
            </span>
          </Button>
        );
      })}
    </section>
  );
}
