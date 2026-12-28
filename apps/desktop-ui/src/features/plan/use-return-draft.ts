import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Workspace } from "../../app/workbench.js";

type Scope = {
  workspace?: Workspace;
  sessionId?: string;
  revisionId?: string;
  main?: string;
  draft: string;
  runnerReady: boolean;
};

// A review can complete after switching chats or after the user started typing.
export function useReturnDraft(
  scope: Scope,
  input: RefObject<HTMLTextAreaElement | null>,
  setDraft: (text: string) => void,
) {
  const latest = useRef<Scope | undefined>(undefined);
  useLayoutEffect(() => {
    latest.current = scope;
    return () => {
      latest.current = undefined;
    };
  });
  if (scope.draft || !scope.runnerReady) return;
  return (text: string) => {
    const current = latest.current;
    if (
      !current?.runnerReady ||
      !input.current ||
      current.draft ||
      current.workspace !== scope.workspace ||
      current.main !== scope.main ||
      current.sessionId !== scope.sessionId ||
      current.revisionId !== scope.revisionId
    )
      return;
    setDraft(text);
    input.current.focus();
  };
}
