import { useEffect, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Icon } from "../../components/Icon.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { Localized } from "../../app/workbench.js";
import { canVisit, visit, type SearchVisit } from "./visit.js";

type Props = Localized & {
  projects: ProjectNavigation;
  conversation: ConversationUiState;
  ready: boolean;
  loadOlder: () => Promise<void>;
  journey: SearchVisit;
};
export function SearchLocation({
  projects,
  conversation: c,
  ready,
  loadOlder,
  journey,
  t,
}: Props) {
  const { target, back } = journey;
  const [status, set] = useState<
    "globalLocate" | "globalMiss" | "globalLocated"
  >("globalLocate");
  const cursor = useRef(new Set<number>());
  const matched =
    projects.active === target.key &&
    projects.rows.some((p) => p.key === target.key && p.path === target.path) &&
    c.sessionId === target.id &&
    c.threadId === target.thread;
  const { transcriptBeforeSeq: before, transcriptComplete: complete } = c;
  const dismiss = projects.setVisit;
  const focus = useRef<HTMLElement>(undefined);
  useEffect(
    () => () => {
      focus.current?.removeAttribute("data-located");
    },
    [],
  );
  useEffect(() => {
    if (status !== "globalLocate") {
      if (status === "globalLocated" && !matched) dismiss?.();
      return;
    }
    if (!ready || !matched) {
      const timer = setTimeout(() => set("globalMiss"), 5000);
      return () => clearTimeout(timer);
    }
    const frame = requestAnimationFrame(() => {
      const viewport = document.querySelector<HTMLElement>(
        ".work-column .transcript",
      );
      if (journey.returning && !target.message) {
        if (viewport && target.bottom) viewport.scrollTop = 0;
        dismiss?.();
        return;
      }
      const row = Array.from(
        viewport?.querySelectorAll<HTMLElement>("[data-message-id]") ?? [],
      ).find((r) =>
        journey.returning
          ? r.dataset.messageId === target.message
          : r.dataset.messageSeq === String(target.seq) &&
            (target.sourceMessage !== undefined
              ? r.dataset.sourceId === target.sourceMessage
              : r.classList.contains("message-user")),
      );
      if (row && viewport) {
        if (journey.returning) {
          viewport.scrollTop +=
            row.getBoundingClientRect().top -
            viewport.getBoundingClientRect().top -
            (target.offset ?? 0);
          dismiss?.();
        } else {
          row.scrollIntoView({ block: "center" });
          row.setAttribute("data-located", "");
          focus.current = row;
          set("globalLocated");
        }
        row.focus({ preventScroll: true });
        return;
      }
      if (
        complete ||
        before === undefined ||
        cursor.current.has(before) ||
        cursor.current.size >= (target.sourceMessage ? 512 : 32)
      ) {
        set("globalMiss");
        return;
      }
      cursor.current.add(before);
      void loadOlder().catch(() => set("globalMiss"));
    });
    return () => cancelAnimationFrame(frame);
  }, [
    before,
    complete,
    loadOlder,
    matched,
    ready,
    journey,
    target,
    status,
    dismiss,
  ]);
  return (
    <div className="search-visit">
      <span role="status">
        {t(
          target.sourceMessage && status === "globalLocated"
            ? target.bookmark
              ? "bookmarkLocated"
              : "branchLocated"
            : status,
        )}
      </span>
      {back && (
        <Button
          className="global-return"
          disabled={!canVisit(projects, back)}
          onClick={() => visit(projects, back, undefined, true)}
        >
          {t(
            target.sourceMessage && !target.bookmark
              ? "branchReturn"
              : "globalBack",
          )}
        </Button>
      )}
      <Button aria-label={t("close")} onClick={() => dismiss?.()}>
        <Icon name="close" size={14} />
      </Button>
    </div>
  );
}
