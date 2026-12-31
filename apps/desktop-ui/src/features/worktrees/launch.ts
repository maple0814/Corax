import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TreeList, WorkEnvironment } from "@corax/protocol";
import type { useRunnerConversation } from "../../app/use-conversation.js";
import { sameProject } from "../../runner/workspace.js";
export type TreeTarget = WorkEnvironment & { repository: string };
export type TreeOutcome =
  | "opened"
  | "cancelled"
  | "treeChanged"
  | "treeBusy"
  | "treeFailed"
  | "projectLimit";
export type StartTree = (target: TreeTarget) => Promise<TreeOutcome>;
type Api = ReturnType<typeof useRunnerConversation>;
export type Arrival = {
  key: string;
  target: TreeTarget;
  live: () => boolean;
  finish: (result: TreeOutcome) => void;
};
export function matchesTree(target: TreeTarget, list: TreeList) {
  return (
    list.repository === target.repository &&
    list.trees.some(
      (t) =>
        sameProject(target.path, t.path) &&
        t.head === target.head &&
        t.branch === target.branch,
    )
  );
}
export function useTreeLaunch() {
  const [arrival, set] = useState<Arrival>();
  const active = useRef<Arrival | undefined>(undefined);
  useEffect(() => () => active.current?.finish("treeFailed"), []);
  function prepare(key: string, target: TreeTarget) {
    return new Promise<TreeOutcome>((resolve) => {
      const request: Arrival = {
        key,
        target,
        live: () => active.current === request,
        finish(result) {
          if (!request.live()) return;
          clearTimeout(timer);
          active.current = undefined;
          set(undefined);
          resolve(result);
        },
      };
      const timer = setTimeout(() => request.finish("treeFailed"), 30000);
      active.current = request;
      set(request);
    });
  }
  return { arrival, prepare };
}
function occupied(api: Api) {
  return (
    api.isBusy ||
    api.workspaceSelecting ||
    api.sessionPage.busy ||
    api.conversation.selectionBlocked ||
    !!api.draft ||
    api.sessions.some(
      (s) =>
        s.id === api.conversation.sessionId &&
        s.threadId === api.conversation.threadId &&
        s.hasDraft,
    ) ||
    !!api.materials.items.length ||
    !!api.materials.pending ||
    !!api.outbox.items.length
  );
}
// The target controller stays in the background until its actual selection is blank.
export function useTreeArrival(request: Arrival | undefined, api: Api) {
  const latest = useRef(api);
  const started = useRef<Arrival | undefined>(undefined);
  const [cleared, mark] = useState<Arrival>();
  useLayoutEffect(() => {
    latest.current = api;
  });
  useEffect(() => {
    if (!request?.live()) return;
    const { target, finish } = request;
    if (api.runnerState === "error") return finish("treeFailed");
    if (api.runnerState !== "ready" || api.replaying || !api.workspace) return;
    if (!sameProject(target.path, api.workspace)) return finish("treeChanged");
    if (occupied(api)) return finish("treeBusy");
    if (cleared === request) {
      if (
        !api.conversation.sessionId &&
        !api.conversation.threadId &&
        !api.conversation.messages.length
      )
        finish("opened");
      return;
    }
    if (started.current === request) return;
    if (api.conversation.sessionId && !api.deskControl.snapshot) {
      if (api.deskControl.failed) finish("treeFailed");
      return;
    }
    if (api.deskControl.snapshot?.items.length) return finish("treeBusy");
    started.current = request;
    const controller = api.workspaceDesk;
    const { sessionId, threadId } = api.conversation;
    void controller({ kind: "trees" })
      .then(async (list) => {
        if (!request.live()) return;
        const current = latest.current;
        if (
          current.workspaceDesk !== controller ||
          current.conversation.sessionId !== sessionId ||
          current.conversation.threadId !== threadId ||
          current.runnerState !== "ready" ||
          current.replaying ||
          !sameProject(target.path, list.root) ||
          !matchesTree(target, list)
        )
          return finish("treeChanged");
        if (occupied(current)) return finish("treeBusy");
        if (
          current.conversation.sessionId &&
          !(await current.newConversation())
        )
          return finish("treeFailed");
        if (request.live()) mark(request);
      })
      .catch(() => finish("treeFailed"));
  });
}
