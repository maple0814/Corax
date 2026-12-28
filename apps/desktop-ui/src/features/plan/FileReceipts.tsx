import { Button } from "@base-ui/react/button";
import type { WorkflowGraph } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import {
  receiptAttempt,
  type VerifiedReport,
} from "../workbench/artifact-attempts.js";
import type { DiagramApi } from "../workbench/ImplementationPanel.js";
import { InspectArtifact } from "./InspectArtifact.js";

export type FileEvidence = {
  nodes: VerifiedReport["nodes"];
  open?: (key: string) => void;
  inspect?: DiagramApi;
  sessionId?: string;
};

export function FileReceipts({
  t,
  graph,
  nodes,
  open,
  inspect,
  sessionId,
}: Localized & FileEvidence & { graph: WorkflowGraph }) {
  return (
    <>
      <h4>{t("flowFileReceipts")}</h4>
      {!graph.artifacts.length && <small>{t("flowNoFileReceipts")}</small>}
      {graph.artifacts.map((a) => {
        const match = receiptAttempt(graph, nodes, a);
        const attempt =
          match &&
          t("workflowAttempt").replace(
            "{number}",
            String(match.attempt.number),
          );
        const target = match?.attempt.target;
        const action = t(
          a.action === "unconfirmed"
            ? "flowUnconfirmed"
            : a.action === "created"
              ? "flowCreatedByCorax"
              : "flowChecksum",
        );
        return (
          <p
            key={`${graph.runId}:${graph.hash}:${a.index}`}
            className="workflow-file"
          >
            <code>
              #{a.index} · {a.stepId}
            </code>{" "}
            {action} · {a.file}
            {match && (
              <small>
                {a.action === "verified"
                  ? t("instance_local")
                  : `${t("flowContentProvider")} · ${match.step.executorProfileId === "main" ? t("mainAgent") : match.step.executorProfileId}`}{" "}
                · {attempt}
              </small>
            )}
            <small>
              {a.action === "unconfirmed" ? t("flowExpectedDigest") : "SHA-256"}{" "}
              · {a.sha256}
            </small>
            {open && target && typeof target !== "string" && (
              <Button
                type="button"
                aria-label={`${t("workflowLocate")} · ${a.stepId} · ${attempt} · ${action} #${a.index}`}
                onClick={() => open(target.key)}
              >
                {t("workflowLocate")}
              </Button>
            )}
            {a.action === "unconfirmed" && sessionId && inspect && (
              <InspectArtifact
                t={t}
                api={inspect}
                request={{
                  type: "workflow.inspect",
                  sessionId,
                  runId: graph.runId,
                  hash: graph.hash,
                  index: a.index,
                }}
              />
            )}
          </p>
        );
      })}
    </>
  );
}
