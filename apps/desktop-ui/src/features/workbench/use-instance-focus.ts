import { useLayoutEffect, useRef, type RefObject } from "react";
import type { WorkPanel } from "../../app/workbench.js";

// Only a direct link from the sidebar, workflow or diagram takes precedence over the
// tab's reading position. Selected already includes the first-event check.
export function useInstanceFocus(
  scroll: RefObject<HTMLElement | null>,
  panel: WorkPanel | undefined,
  scope: string | undefined,
  selected: string | undefined,
) {
  const pending = useRef<{ scope: string; key: string } | undefined>(undefined);
  useLayoutEffect(() => {
    const request = pending.current;
    pending.current = undefined;
    const box = scroll.current;
    if (
      !request ||
      !box ||
      panel !== "agents" ||
      request.scope !== scope ||
      !selected ||
      request.key !== selected
    )
      return;
    const detail = box.querySelector<HTMLElement>(".instance-detail");
    if (!detail) return;
    detail.focus({ preventScroll: true });
    const viewport = box.getBoundingClientRect();
    const bounds = detail.getBoundingClientRect();
    if (bounds.top < viewport.top || bounds.bottom > viewport.bottom)
      box.scrollTop += bounds.top - viewport.top;
  });
  return (key: string) => {
    if (scope) pending.current = { scope, key };
  };
}
