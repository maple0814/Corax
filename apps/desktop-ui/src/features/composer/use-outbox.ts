import { useLayoutEffect, useRef, useState } from "react";
import {
  orchestrationInput,
  isPending,
  type AgentPolicy,
  type ModelSelection,
} from "@corax/protocol";
import {
  queueAction,
  queuedInput,
  reorder,
  type Queue,
  type QueuedMessage,
} from "./queue.js";
import type { QueueWriter } from "./use-desk-history.js";
import type { MaterialsControl } from "./use-materials.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { planLocksComposer } from "../workbench/plan-composer.js";

type Options = {
  history: import("./use-desk-history.js").DeskHistory;
  owner?: string;
  target?: string;
  model?: ModelSelection;
  policy?: AgentPolicy;
  conversation: ConversationUiState;
  draft: string;
  setDraft: (text: string) => void;
  materials: MaterialsControl;
  send: (item: QueuedMessage) => Promise<string | undefined>;
};
export function useOutbox({
  history,
  owner,
  target,
  model,
  conversation: c,
  draft,
  setDraft,
  materials,
  send,
  policy,
}: Options) {
  const [all, update] = useState(() => new Map<string, Queue>());
  const prevOwner = useRef(owner);
  const claim = useRef<string | undefined>(undefined);
  function change(
    key: string,
    action: (old: Queue | undefined) => Queue | undefined,
  ) {
    update((before) => {
      const next = new Map(before);
      const value = action(before.get(key));
      if (value?.items.length) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }
  const q = owner ? all.get(owner) : undefined;
  type Checkpoint = {
    call: typeof history.call;
    items: QueuedMessage[];
    writer: QueueWriter;
  };
  const known = useRef<Checkpoint>(undefined);
  // Even an empty queue is an edit until its deletion has been acknowledged.
  const pending = useRef(new Map<string, Checkpoint>());
  const [failures, setFailures] = useState(() => new Set<string>());
  const [retry, requestRetry] = useState<{
    owner: string;
    call: typeof history.call;
  }>();
  const saveFailed = owner && failures.has(owner) ? owner : undefined;
  function record(key: string, failed: boolean) {
    setFailures((previous) => {
      const next = new Set(previous);
      if (failed) next.add(key);
      else next.delete(key);
      return next;
    });
  }
  const [persisted, acknowledge] = useState<QueuedMessage[]>();
  useLayoutEffect(() => {
    if (!owner || !history.snapshot || !history.writer) return;
    if (known.current?.call !== history.call) {
      acknowledge(undefined);
      const edit = pending.current.get(owner);
      // When there are no unsettled local edits, the loaded revision and its
      // contents must move together, including changes made in another window.
      const items = q?.sending
        ? q.items
        : (edit?.items ?? history.snapshot.items);
      known.current = {
        call: history.call,
        items,
        writer: edit?.writer ?? history.writer,
      };
      if (!q?.sending && q?.items !== items && (q || items.length))
        change(owner, () => ({ items, paused: true, after: "" }));
      return;
    }
    if (
      !(retry?.owner === owner && retry.call === history.call) &&
      (q?.items === known.current.items || (!q && !known.current.items.length))
    )
      return;
    if (retry) requestRetry(undefined);
    const items = q?.items ?? [];
    const writer = known.current.writer;
    const checkpoint = { call: history.call, items, writer };
    known.current = checkpoint;
    pending.current.set(owner, checkpoint);
    acknowledge(undefined);
    void writer
      .persist(items, history.call)
      .then(() => {
        if (pending.current.get(owner) !== checkpoint) return;
        pending.current.delete(owner);
        if (known.current === checkpoint) acknowledge(items);
        record(owner, false);
      })
      .catch(() => {
        if (pending.current.get(owner) !== checkpoint) return;
        record(owner, true);
        change(owner, (old) => old && { ...old, paused: true });
      });
  });
  const ready =
    !!history.snapshot &&
    !history.failed &&
    saveFailed !== owner &&
    !!target &&
    !c.historyReadOnly &&
    !c.selectionBlocked &&
    !c.error &&
    !c.activeRun &&
    !c.orchestrationPending &&
    !c.sessionCreationUnknown &&
    !c.invalidPlan &&
    !planLocksComposer(
      c.plans?.at(-1),
      c.workflows,
      c.workflowIssues,
      c.facts,
    ) &&
    !c.approvals.some((a) => a.status === "requested") &&
    !c.userInputs.some((a) => a.status === "pending");
  const latest = c.turnTimings.at(-1);
  const ordinary =
    !!latest &&
    !c.orchestrationTurnIds.includes(latest.turnId) &&
    c.messages.some(
      (m) =>
        m.id === latest.requestMessageId &&
        m.role === "user" &&
        !m.text.trimStart().startsWith("/") &&
        !m.delivery,
    );
  const available =
    !!owner &&
    ready &&
    ordinary &&
    c.turnStatus === "running" &&
    c.turnId === latest?.turnId &&
    !q?.paused &&
    !q?.sending &&
    (q?.items.length ?? 0) < 8 &&
    (!!q || all.size < 16);
  const candidate =
    available &&
    !materials.blocked &&
    queuedInput(draft, materials.items) &&
    orchestrationInput(draft, policy).intent === "native";
  const overLimit =
    candidate &&
    !isPending([
      ...(q?.items ?? []).map(({ id, text, target, materials }) => ({
        id,
        text,
        target,
        materials,
      })),
      {
        id: "00000000-0000-0000-0000-000000000000",
        target,
        text: draft,
        materials: materials.items,
      },
    ]);
  const canQueue = candidate && !overLimit;
  useLayoutEffect(() => {
    const prev = prevOwner.current;
    prevOwner.current = owner;
    if (prev && prev !== owner && all.has(prev))
      change(prev, (old) => old && { ...old, paused: true });
    if (
      q &&
      !q.paused &&
      !q.sending &&
      owner &&
      (!ready ||
        c.turnStatus === "interrupt_requested" ||
        c.turnStatus === "start_unknown")
    ) {
      change(owner, (old) => old && { ...old, paused: true });
      return;
    }
    if (
      !q ||
      !owner ||
      claim.current ||
      persisted !== q.items ||
      known.current?.items !== q.items
    )
      return;
    const action = queueAction(q, c, ready && ordinary ? target : undefined);
    if (action === "wait") return;
    if (action === "pause") {
      change(owner, (old) => old && { ...old, paused: true });
      return;
    }
    const item = q.items[0];
    claim.current = item.id;
    change(owner, (old) => old && { ...old, sending: item.id });
    void send(item)
      .catch(() => undefined)
      .then((turn) => {
        claim.current = undefined;
        change(owner, (old) => {
          if (!old || old.sending !== item.id) return old;
          if (!turn) return { ...old, sending: undefined, paused: true };
          return { items: old.items.slice(1), after: turn, paused: old.paused };
        });
      });
  });
  const editable =
    !draft && !materials.items.length && !materials.blocked && !q?.sending;
  return {
    overLimit,
    loadFailed: history.failed,
    retrySave: () => owner && requestRetry({ owner, call: history.call }),
    failed: saveFailed === owner && !!owner,
    items: history.snapshot ? (q?.items ?? []) : [],
    paused: q?.paused,
    sending: q?.sending,
    available,
    canQueue,
    editable,
    canAdd: materials.canAdd,
    enqueue() {
      if (!canQueue || !owner || !target || !c.turnId) return;
      const after = c.turnId;
      const item = {
        id: crypto.randomUUID(),
        text: draft,
        materials: materials.items,
        target,
        model,
      };
      change(owner, (old) => ({ after, items: [...(old?.items ?? []), item] }));
      setDraft("");
      materials.clear();
    },
    move(id: string, by: -1 | 1) {
      if (owner && !q?.sending)
        change(
          owner,
          (old) => old && { ...old, items: reorder(old.items, id, by) },
        );
    },
    remove(item: QueuedMessage, edit = false) {
      if (
        !owner ||
        q?.sending ||
        !q?.items.includes(item) ||
        (edit && (!editable || (!!item.materials.length && !materials.canAdd)))
      )
        return;
      if (edit) {
        setDraft(item.text);
        if (item.materials.length) materials.add(item.materials);
      }
      change(
        owner,
        (old) => old && { ...old, items: old.items.filter((i) => i !== item) },
      );
    },
  };
}
export type OutboxControl = ReturnType<typeof useOutbox>;
