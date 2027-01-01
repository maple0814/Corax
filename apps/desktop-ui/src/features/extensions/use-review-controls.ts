import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ExtensionAction,
  ExtensionCommand,
  ExtensionReport,
} from "@corax/protocol";

export type ExtensionApi = (
  command: ExtensionCommand,
) => Promise<ExtensionReport>;

export function useReviewControls(api: ExtensionApi) {
  const [report, show] = useState<ExtensionReport>();
  const [pending, setPending] = useState<ExtensionAction>();
  const request = useRef<ExtensionCommand | undefined>(undefined);
  const act = useCallback(
    async (action: ExtensionAction, ticket?: string) => {
      if (request.current || (action === "uninstall" && !ticket)) return;
      const command: ExtensionCommand = {
        type: "extension.manage",
        action,
        ...(ticket ? { ticket } : {}),
      };
      request.current = command;
      setPending(action);
      try {
        const data = await api(command);
        if (request.current === command) show(data);
      } catch {
        if (request.current === command)
          show({ state: "blocked", clients: 0, result: "failed" });
      } finally {
        if (request.current === command) {
          request.current = undefined;
          setPending(undefined);
        }
      }
    },
    [api],
  );
  useEffect(() => {
    show(undefined);
    void act("status");
    return () => {
      request.current = undefined;
    };
  }, [act]);
  return { report, pending, act };
}
