import type { ApprovalDecision } from "@corax/protocol";
import type { ConversationApproval } from "../app/conversation-state.js";
import type { LocalizedView } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = LocalizedView & {
  approval: ConversationApproval;
  onDecision: (decision: ApprovalDecision) => Promise<void>;
};

export function ApprovalCard({ t, language, approval, onDecision }: Props) {
  const isPending = approval.status === "requested";
  const isSending = approval.responseState === "sending";
  const isUnknown = approval.responseState === "unknown";
  const canRespond = isPending && !isSending && !isUnknown;
  const title =
    approval.kind === "command"
      ? t("approvalCommand")
      : t("approvalFileChange");
  const responseMessage =
    approval.responseState === "sending"
      ? t("approvalSending")
      : approval.responseState === "unknown"
        ? t("approvalResponseUnknown")
        : approval.responseState === "failed"
          ? t("approvalResponseFailed")
          : undefined;
  const statusMessage = !isPending
    ? approval.status === "unknown"
      ? t("approvalResponseUnknown")
      : approval.status === "failed"
        ? t("approvalResponseFailed")
        : approval.status === "expired"
          ? t("approvalExpired")
          : approval.decision === "accept"
            ? t("approvalAccepted")
            : approval.decision === "decline"
              ? t("approvalDeclined")
              : approval.decision === "cancel"
                ? t("approvalCancelled")
                : t("approvalFinalized")
    : undefined;

  return (
    <article
      className={`approval-card ${isPending ? "is-pending" : "is-resolved"}`}
    >
      <header className="approval-card-header">
        <div className="approval-card-title">
          <span className="approval-card-icon" aria-hidden="true">
            <Icon name="shield" size={16} />
          </span>
          <div>
            <strong>{title}</strong>
            <small>{isPending ? t("approvalRequested") : statusMessage}</small>
          </div>
        </div>
        <time dateTime={approval.expiresAt}>
          {isPending
            ? new Intl.DateTimeFormat(language, {
                hour: "2-digit",
                minute: "2-digit",
              }).format(new Date(approval.expiresAt))
            : ""}
        </time>
      </header>

      <div className="approval-card-details">
        {approval.command && (
          <div className="approval-detail-row">
            <span>{t("approvalCommandText")}</span>
            <code>{approval.command}</code>
          </div>
        )}
        {approval.target && (
          <div className="approval-detail-row">
            <span>{t("approvalTarget")}</span>
            <code>{approval.target}</code>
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

      {responseMessage && (
        <p className="approval-card-message" role="status">
          {responseMessage}
        </p>
      )}

      {isPending && (
        <footer className="approval-card-actions">
          <button
            type="button"
            className="approval-action approval-action-allow"
            disabled={!canRespond || !approval.canAccept}
            onClick={() => void onDecision("accept")}
          >
            {t("approvalAllow")}
          </button>
          <button
            type="button"
            className="approval-action approval-action-decline"
            disabled={!canRespond}
            onClick={() => void onDecision("decline")}
          >
            {t("approvalDecline")}
          </button>
          <button
            type="button"
            className="approval-action approval-action-cancel"
            disabled={!canRespond}
            onClick={() => void onDecision("cancel")}
          >
            {t("approvalCancel")}
          </button>
        </footer>
      )}
    </article>
  );
}
