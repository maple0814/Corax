import { OpenSource } from "../studio/OpenSource.js";
import { Button } from "@base-ui/react/button";
import { DiagramReceipts } from "./DiagramReceipts.js";
import type { VerifiedReport } from "./artifact-attempts.js";
import { useState } from "react";
import type { Implementation } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { DiagramActions } from "./use-diagram-actions.js";
import { diagramLabel } from "./use-diagram-selection.js";
import { SourceDiffView } from "./SourceDiffView.js";
import { diagramFollowup } from "./diagram-followup.js";
import { canReceiveDraft, type FollowupDraft } from "./followup-draft.js";

type Props = Localized & {
  conversation: ConversationUiState;
  actions: DiagramActions;
  connected: boolean;
  draft?: FollowupDraft;
  report: Implementation;
  previous?: Implementation;
  node: number;
  incomplete: boolean;
  record?: VerifiedReport;
  open?: (key: string) => void;
};
export function DiagramNodeDetails({
  t,
  conversation: c,
  actions: { run, pending, failures },
  connected,
  draft,
  report: r,
  previous,
  node,
  incomplete,
  record,
  open,
}: Props) {
  const [output, setOutput] = useState<Awaited<ReturnType<typeof run>>>();
  const { sessionId, id } = r,
    action = r.actions[node],
    file = r.files[action.file];
  const opinion = c.opinions?.find((x) => x.id === id && x.node === node);
  const unconfirmed = failures.some((x) => x.id === id && x.node === node);
  const baseline = previous?.files.find((f) => f.path === file.path);
  const replaced =
    baseline && baseline.directoryDigest !== file.directoryDigest;
  const writable =
    draft && !pending && !incomplete && canReceiveDraft(c, connected);

  return (
    <>
      <strong>
        {diagramLabel(r, node, t)} · {file.path}:{action.line} ·{" "}
        {file.digest.slice(0, 12)}
      </strong>
      <OpenSource t={t} file={file.path} line={action.line} />
      {record && open && file.step !== null ? (
        <DiagramReceipts t={t} record={record} open={open} file={file} />
      ) : (
        !incomplete && (
          <small>
            {file.step ?? t("diagramSelected")}{" "}
            {file.evidence !== null && `#${file.evidence}`}
          </small>
        )
      )}
      <Button
        disabled={pending || !connected}
        onClick={() => {
          setOutput(undefined);
          void run({ type: "diagram.source", id, sessionId, node }).then(
            setOutput,
          );
        }}
      >
        {t("diagramSource")}
      </Button>
      {replaced && <small>{t("diagramDirectoryChanged")}</small>}
      {previous && baseline && !replaced && (
        <Button
          disabled={pending || !connected}
          onClick={() => {
            setOutput(undefined);
            void run({
              type: "diagram.diff",
              id,
              previous: previous.id,
              sessionId,
              node,
            }).then(setOutput);
          }}
        >
          {t("diagramDiff")}
        </Button>
      )}
      {previous && !baseline && <small>{t("diagramDiffNoFile")}</small>}
      {output?.diff && previous && baseline && !replaced ? (
        <SourceDiffView
          t={t}
          diff={output.diff}
          before={baseline.digest}
          after={file.digest}
        />
      ) : (
        output && (
          <pre role="status">
            {output.error ? t(output.error) : output.line}
          </pre>
        )
      )}
      <small>{t("diagramOpinion")}</small>
      <div className="attempt-actions">
        {(["accepted", "missing"] as const).map((decision) => (
          <Button
            key={decision}
            aria-pressed={opinion?.decision === decision}
            disabled={!connected || pending}
            onClick={() => {
              setOutput(undefined);
              void run({
                type: "diagram.review",
                id,
                sessionId,
                node,
                decision,
              });
            }}
          >
            {t(`diagram_${decision}`)}
          </Button>
        ))}
      </div>
      <small>
        {t(
          !writable
            ? "followupUnavailable"
            : draft.occupied
              ? "followupOccupied"
              : "followupHint",
        )}
      </small>
      <Button
        disabled={!writable || draft.occupied}
        onClick={() =>
          draft?.fill(
            diagramFollowup(
              t,
              r,
              node,
              unconfirmed ? undefined : opinion,
              record,
            ),
          )
        }
      >
        {t("diagramRequest")}
      </Button>
    </>
  );
}
