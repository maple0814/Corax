import { Button } from "@base-ui/react/button";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { useMemo } from "react";
import type {
  ConversationMessage,
  ConversationUiState,
} from "../../app/conversation-state.js";
import type { Localized, LocalizedView } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { nativeFlow } from "../workbench/native-flow.js";
import { instanceStatus } from "../workbench/instance-label.js";
import { agentAddress } from "./resources.js";
import { ResourceLink } from "./Links.js";
import { useDesk } from "./use-desk.js";

const levels = ["brief", "standard", "detailed", "full"] as const;
export function DetailDensity({ t }: Localized) {
  const desk = useDesk();
  if (!desk) return null;
  return (
    <Dropdown
      className="desk-density icon-button"
      icon={<Icon name="sliders" size={16} />}
      label={t("deskDensity")}
      value={desk.state.density}
      onChange={desk.density}
      options={levels.map((value) => ({ value, label: t(`desk_${value}`) }))}
    />
  );
}
type Run = ReturnType<typeof nativeFlow>["runs"][number];
// Match the reducer's structured message identity only. Imported or ambiguous
// messages must not acquire another turn's tools from their display order.
function assistantTurn(m: ConversationMessage) {
  if (m.role !== "assistant" || m.imported || !m.id.startsWith("[")) return;
  try {
    const id: unknown = JSON.parse(m.id);
    if (
      Array.isArray(id) &&
      id.length === 3 &&
      id[0] === "assistant" &&
      typeof id[1] === "string"
    )
      return id[1] as string;
  } catch {
    return;
  }
}
export function useTurnDetails(c: ConversationUiState, connected: boolean) {
  return useMemo(() => {
    const turns = new Map<string, Run>();
    const { runs } = nativeFlow(c, connected);
    const byTurn = new Map(runs.map((r) => [r.main.turn, r]));
    for (const m of c.messages) {
      const id = assistantTurn(m);
      const run = id && byTurn.get(id);
      if (!run || !run.steps.length) continue;
      turns.set(m.id, run);
      byTurn.delete(id);
    }
    return turns;
  }, [c.messages, c.activities, c.instances, connected]);
}
export function TurnDetails({
  run,
  t,
  connected,
}: LocalizedView & { run: Run; connected: boolean }) {
  const desk = useDesk();
  if (!desk) return null;
  const { density, disclosures } = desk.state;
  const key = JSON.stringify([run.main.key, run.main.firstSeq]);
  const expanded =
    disclosures.get(key) ?? (density === "detailed" || density === "full");
  // Tool and file activities now have independent rows in the conversation.
  // Keep only child-instance links in this expandable turn summary.
  const childSteps = run.steps.filter((step) => step.kind === "child");
  const list = expanded
    ? childSteps
    : childSteps.filter(
        (step) => step.instance.state !== "completed" || density === "standard",
      );
  return (
    <section className="turn-progress">
      <Button
        type="button"
        className="turn-toggle"
        aria-expanded={expanded}
        onClick={() => desk.disclose(key, !expanded)}
      >
        <Icon name={expanded ? "chevron" : "right"} size={13} />
        {t("deskTrail")} · {run.steps.length}
        {(density !== "brief" || run.main.state !== "completed") &&
          ` · ${instanceStatus(t, run.main, connected)}`}
      </Button>
      {run.main.activityLimited && <small>{t("activityLimit")}</small>}
      {list.map((step) => (
        <ResourceLink key={step.seq} t={t} to={agentAddress(step.instance)}>
          {t("instance_child")} · {step.instance.model} ·{" "}
          {instanceStatus(t, step.instance, connected)}
        </ResourceLink>
      ))}
      {expanded && (
        <ResourceLink t={t} to={agentAddress(run.main)}>
          {t("deskOpenAgent")}
        </ResourceLink>
      )}
    </section>
  );
}
