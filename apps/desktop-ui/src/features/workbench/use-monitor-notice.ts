import {
  useLayoutEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { WorkPanel } from "../../app/workbench.js";
import type { GeneralPreferences } from "../preferences/model.js";

export function useMonitorNotice(
  notice: ConversationUiState["monitorNotice"],
  { autoOpenMonitor, showNativeChildren }: GeneralPreferences,
  available: boolean,
  setPanel: Dispatch<SetStateAction<WorkPanel | undefined>>,
  openChild?: (instanceKey: string) => boolean,
) {
  const handled = useRef(notice);
  useLayoutEffect(() => {
    if (handled.current === notice) return;
    handled.current = notice;
    if (
      !notice ||
      !available ||
      !autoOpenMonitor ||
      (notice.kind === "child" && !showNativeChildren) ||
      document.querySelector("dialog[open]")
    )
      return;
    if (notice.kind === "child" && openChild?.(notice.instanceKey)) return;
    setPanel((current) => current ?? "agents");
  }, [
    notice,
    available,
    autoOpenMonitor,
    showNativeChildren,
    setPanel,
    openChild,
  ]);
}
