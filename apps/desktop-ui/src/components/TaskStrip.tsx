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
import type { PlanView } from "@corax/protocol";
export type OpenAgent = (item: Instance) => void;
export function TaskStrip({
  t,
  instances = [],
  connected,
  plans,
  onOpen,
}: Localized & {
  instances?: readonly Instance[];
  connected: boolean;
  plans?: readonly PlanView[];
  onOpen?: OpenAgent;
}) {
  const { showNativeChildren } = useContext(PreferencesContext).general;
  const agents = activeSidebarAgents(instances, connected)
    .filter(
      (item) =>
        item.role !== "main" && (showNativeChildren || item.role !== "child"),
    )
    .sort((a, b) => (a.firstSeq ?? 0) - (b.firstSeq ?? 0));
  if (!agents.length) return null;
  return (
    <section className="task-strip" aria-label={t("runningAgents")}>
      {agents.map((agent) => {
        const status = instanceStatus(t, agent, connected);
        const fact = agent.fact;
        const step =
          fact?.stepId &&
          plans
            ?.find(
              (p) =>
                p.revision.revisionId === fact.revisionId &&
                p.revision.hash === fact.hash,
            )
            ?.revision.draft.steps.find((s) => s.stepId === fact.stepId);
        const title =
          (step && step.title) ||
          fact?.stepId ||
          [t(`instance_${agent.role}`), agent.model]
            .filter(Boolean)
            .join(" · ");
        const identity =
          agent.firstSeq === undefined ? "" : ` · #${agent.firstSeq}`;
        const description = `${instanceLabel(agent, false, t, instances)} · ${status}`;
        return (
          <Button
            type="button"
            className="task-chip"
            key={JSON.stringify([agent.key, agent.firstSeq])}
            title={`${title} · ${instanceModel(agent, instances)} · ${status}`}
            aria-label={`${t("openAgentMonitor")}: ${description}${identity}`}
            disabled={!onOpen || !agent.firstSeq}
            onClick={() => onOpen?.(agent)}
          >
            <span
              aria-hidden="true"
              className="task-state"
              data-state={connected ? agent.state : "unknown"}
            />
            <strong>
              {title}
              {identity}
            </strong>
            <small>{status}</small>
          </Button>
        );
      })}
    </section>
  );
}
