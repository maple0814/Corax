import { runtimeNames } from "@corax/protocol";
import { AgentMark } from "../../components/AgentMark.js";
import { markForAgent } from "../providers/agent-identity.js";
import type { Instance } from "../workbench/agent-projection.js";

export function TurnIdentity({
  instances,
  turn,
}: {
  instances?: Instance[];
  turn: string;
}) {
  const matches = instances?.filter(
    (instance) => instance.role === "main" && instance.turn === turn,
  );
  if (matches?.length !== 1) return null;
  const recipient = matches[0].recipient;
  if (!recipient || recipient.source === "compact") return null;
  const agent = recipient.source === "native" ? "codex" : recipient.agent;
  if (!agent) return null;
  const station =
    recipient.source === "api" ? recipient.stationName : undefined;
  return (
    <span className="turn-identity">
      <AgentMark kind={markForAgent(agent)} size={16} />
      <strong>{runtimeNames[agent]}</strong>
      <span>{recipient.model}</span>
      {station && <bdi>{station}</bdi>}
    </span>
  );
}
