import { useEffect, useState } from "react";
import { Button } from "@base-ui/react/button";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Localized } from "../../app/workbench.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { InboxTarget } from "./items.js";
import { Icon } from "../../components/Icon.js";

function locate(target: InboxTarget, c: ConversationUiState) {
  const all = (selector: string) =>
    Array.from(
      document.querySelectorAll<HTMLElement>(`.work-column ${selector}`),
    );
  switch (target.kind) {
    case "handoff":
      return Array.from(
        document.querySelectorAll<HTMLElement>("[data-handoff-digest]"),
      ).find((el) => el.dataset.handoffDigest === target.ref);
    case "input":
    case "approval": {
      if (
        target.turn !== c.turnId ||
        c.turnStatus !== "running" ||
        c.historyReadOnly ||
        (target.expires !== undefined && Date.now() >= target.expires)
      )
        return;
      return all(
        target.kind === "input"
          ? ".user-input-card[data-input-id]"
          : ".approval-card.is-pending",
      ).find(
        (el) =>
          el.dataset.turnId === target.turn &&
          (target.kind === "input"
            ? el.dataset.inputId
            : el.dataset.approvalId) === target.ref,
      );
    }
    case "review":
    case "run": {
      const plan = c.plans?.at(-1);
      if (
        !plan ||
        plan.revision.revisionId !== target.ref ||
        c.invalidPlan ||
        (target.kind === "review" && plan.review)
      )
        return;
      return all(".plan-sheet").find(
        (el) => el.dataset.revisionId === target.ref,
      );
    }
    case "failure":
      return all('.conversation-turn-work[data-status="failed"]').find(
        (el) => el.dataset.turnId === target.ref,
      );
    case "unread":
      return all(".transcript").at(-1);
  }
}
export function InboxFocus({
  target,
  projects,
  c,
  ready,
  t,
}: Localized & {
  target: InboxTarget;
  projects: ProjectNavigation;
  c: ConversationUiState;
  ready: boolean;
}) {
  const [miss, failed] = useState(false);
  const dismiss = projects.goToInbox;
  const bound =
    projects.active === target.key &&
    projects.rows.some((p) => p.key === target.key && p.path === target.path) &&
    target.id === c.sessionId &&
    target.thread === c.threadId;
  useEffect(() => {
    if (!bound || !ready) {
      const timer = setTimeout(() => failed(true), 5000);
      return () => clearTimeout(timer);
    }
    if (miss) return;
    const frame = requestAnimationFrame(() => {
      const node = locate(target, c);
      if (!node) {
        failed(true);
        return;
      }
      if (target.kind === "unread") {
        const jump = document.querySelector<HTMLButtonElement>(
          ".work-column .jump-latest",
        );
        if (jump) jump.click();
        else node.scrollTop = 0;
      } else node.scrollIntoView({ block: "center" });
      if (!node.hasAttribute("tabindex")) node.tabIndex = -1;
      node.focus({ preventScroll: true });
      node.dataset.inboxFocus = "";
      dismiss?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [bound, ready, target, c, dismiss, miss]);
  if (!miss) return null;
  return (
    <div className="search-visit" role="status">
      <span>{t("inboxUnavailable")}</span>
      <Button onClick={() => dismiss?.()} aria-label={t("close")}>
        <Icon name="close" size={14} />
      </Button>
    </div>
  );
}
