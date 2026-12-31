import { Button } from "@base-ui/react/button";
import { useTimestamp } from "../features/preferences/runtime.js";
import type { AgentProfile, ApprovalDecision } from "@corax/protocol";
import type {
  ConversationApproval,
  ConversationUiState,
} from "../app/conversation-state.js";
import {
  approvalAvailable,
  approvalLabel,
  offersDecision,
  visibleApprovals,
} from "../features/workbench/approval-projection.js";
import type { LocalizedView } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = LocalizedView & {
  approval: ConversationApproval;
  available: boolean;
  onDecision: (decision: ApprovalDecision) => Promise<void>;
};

export function ApprovalStack({
  conversation,
  runnerReady,
  profile,
  onDecision,
  t,
  language,
}: LocalizedView & {
  conversation: ConversationUiState;
  runnerReady: boolean;
  profile?: AgentProfile;
  onDecision: (id: string, decision: ApprovalDecision) => Promise<void>;
}) {
  const approvals = visibleApprovals(conversation);
  if (!approvals.length) return null;
  return (
    <div className="approval-stack" aria-label={t("approvalRequested")}>
      {approvals.map((approval) => (
        <ApprovalCard
          key={approval.approvalId}
          t={t}
          language={language}
          approval={approval}
          available={approvalAvailable(
            conversation,
            approval,
            runnerReady,
            profile,
          )}
          onDecision={(decision) => onDecision(approval.approvalId, decision)}
        />
      ))}
    </div>
  );
}

function ApprovalCard({ t, approval, available, onDecision }: Props) {
  const timestamp = useTimestamp();
  const isPending = approval.status === "requested";
  const title =
    approval.kind === "app_access"
      ? t("approvalApp")
      : approval.kind === "claude_tool"
        ? t("approvalClaude")
        : approval.kind === "native_tool"
          ? t("approvalAgent")
          : approval.kind === "command"
            ? t("approvalCommand")
            : t("approvalFileChange");
  const hint = approval.canAccept
    ? !offersDecision(approval, "cancel")
      ? "approvalAllowDecline"
      : !offersDecision(approval, "decline")
        ? "approvalAllowCancel"
        : "approvalChoiceHint"
    : !offersDecision(approval, "cancel")
      ? "approvalDeclineOnly"
      : !offersDecision(approval, "decline")
        ? "approvalCancelOnly"
        : "approvalNoAllow";
  const status = approvalLabel(approval);
  const responseMessage =
    isPending &&
    (status === "approvalSending" || status === "approvalResponseUnknown"
      ? t(status)
      : !available
        ? t("approvalUnavailable")
        : status === "approvalResponseFailed" && t(status));

  return (
    <article
      className={`approval-card ${isPending ? "is-pending" : "is-resolved"}`}
      data-approval-id={approval.approvalId}
      data-turn-id={approval.turnId ?? ""}
    >
      <header className="approval-card-header">
        <div className="approval-card-title">
          <span className="approval-card-icon" aria-hidden="true">
            <Icon name="shield" size={16} />
          </span>
          <div>
            <strong>{title}</strong>
            <small>{t(isPending ? "approvalRequested" : status)}</small>
          </div>
        </div>
        <time dateTime={approval.expiresAt}>
          {isPending ? timestamp(approval.expiresAt) : ""}
        </time>
      </header>

      <div className="approval-card-details">
        {approval.command && (
          <div className="approval-detail-row">
            <span>{t("approvalCommandText")}</span>
            <code>{approval.command}</code>
          </div>
        )}
        {approval.kind !== "command" && (
          <div className="approval-detail-row">
            <span>{t("approvalTarget")}</span>
            {approval.target &&
            approval.target !== "Selected workspace files" ? (
              <code>{approval.target}</code>
            ) : (
              <span>{t("approvalTargetMissing")}</span>
            )}
          </div>
        )}
        {approval.cwd && (
          <div className="approval-detail-row">
            <span>{t("approvalWorkingDirectory")}</span>
            <code>{approval.cwd}</code>
          </div>
        )}
        {approval.reason && (
          <div className="approval-detail-row">
            <span>{t("approvalReason")}</span>
            <span>{approval.reason}</span>
          </div>
        )}
      </div>

      {isPending && available && (
        <p className="approval-card-message">{t(hint)}</p>
      )}
      {responseMessage && (
        <p className="approval-card-message" role="status">
          {responseMessage}
        </p>
      )}

      {isPending && (
        <footer className="approval-card-actions">
          {(["accept", "decline", "cancel"] as const).map((decision) => {
            const offered = offersDecision(approval, decision);
            if (approval.availableDecisions && !offered) return null;
            return (
              <Button
                key={decision}
                type="button"
                className={`approval-action approval-action-${decision === "accept" ? "allow" : decision}`}
                disabled={!available || !offered}
                onClick={() => void onDecision(decision)}
              >
                {t(
                  decision === "accept"
                    ? "approvalAllow"
                    : decision === "decline"
                      ? "approvalDecline"
                      : "approvalCancel",
                )}
              </Button>
            );
          })}
        </footer>
      )}
    </article>
  );
}
