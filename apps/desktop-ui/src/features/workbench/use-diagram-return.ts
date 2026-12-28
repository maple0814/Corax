import { useLayoutEffect, useRef, useState } from "react";
import type { DiagramView, Implementation } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { WorkPanel } from "../../app/workbench.js";
import type { ReporterReference } from "./reporter-target.js";

export type DiagramOrigin = {
  report: Implementation;
  // Direct file links use the report's default view; a return restores it.
  view?: DiagramView;
  node?: number;
  attemptKey?: string;
  reporter?: ReporterReference;
};

type Visit = {
  scope: string;
  origin: DiagramOrigin;
  close?: string;
  rebuild?: string;
};

// Both directions use the exact immutable snapshot, still unique in this
// conversation. No selection survives an unrelated panel visit.
export function useDiagramReturn(
  scope: string | undefined,
  c: ConversationUiState,
  panel?: WorkPanel,
) {
  const [visit, remember] = useState<Visit>();
  const snapshot = visit?.origin.report;
  const matches =
    snapshot && c.implementations?.filter((v) => v.id === snapshot.id);
  const origin =
    visit &&
    visit.scope === scope &&
    visit.close === c.lastCloseEvent &&
    visit.rebuild === c.rebuiltAt &&
    snapshot?.sessionId === c.sessionId &&
    matches?.length === 1 &&
    matches[0] === snapshot
      ? visit.origin
      : undefined;
  const browsing = panel === "agents" || panel === "context";
  useLayoutEffect(() => {
    if (visit && (!origin || !browsing)) remember(undefined);
  }, [visit, origin, browsing]);
  return {
    origin,
    leave: (from: DiagramOrigin) => {
      if (scope)
        remember({
          scope,
          origin: from,
          close: c.lastCloseEvent,
          rebuild: c.rebuiltAt,
        });
    },
  };
}

// Focus only on the initial mount. Subsequent snapshots or toggles must
// never steal focus or reopen a disclosure the user has closed.
export function useReturnFocus(origin?: DiagramOrigin) {
  const root = useRef<HTMLElement>(null);
  const initial = useRef(origin);
  useLayoutEffect(() => {
    const panel = root.current,
      from = initial.current;
    if (!panel || !from) return;
    initial.current = undefined;
    if (from.reporter) {
      const link = panel.querySelector<HTMLButtonElement>(
        "[data-return-reporter]",
      );
      if (link) {
        link.focus();
        return;
      }
    }
    if (from.attemptKey) {
      const target = panel.querySelector<HTMLButtonElement>(
        "[data-return-attempt]",
      );
      const record = panel.querySelector("details");
      if (record) record.open = true;
      const step = target?.closest("details");
      if (step) step.open = true;
      (target ?? record?.querySelector("summary"))?.focus();
    } else {
      const button = panel.querySelector<HTMLElement>(
        '.diagram-list button[aria-pressed="true"]',
      );
      (
        button ?? panel.querySelector<HTMLInputElement>(".diagram-search input")
      )?.focus();
    }
  }, []);
  return root;
}
