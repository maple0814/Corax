import { useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import {
  isDiagramCommand,
  isDiagramSnapshot,
  isNativeModel,
  isNativeReportRange,
  nativeKey,
  type DiagramSnapshot,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Text } from "../../app/workbench.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import type { DiagramApi } from "./ImplementationPanel.js";
import { nativeFlow } from "./native-flow.js";

// Use retained, closed main instances only. Display order and model names are
// not identities; a trimmed or replaced selection must not become "latest".
export function nativeReportChoices(c: ConversationUiState, t: Text) {
  const counts = new Map<string, number>();
  for (const row of c.instances ?? [])
    if (row.role === "main" && row.turn)
      counts.set(row.turn, (counts.get(row.turn) ?? 0) + 1);
  return nativeFlow(c, false).runs.flatMap(({ main }) => {
    const { start, end, compact } = main.nativeReceipt;
    const basis = main.turn;
    const nativeRange = { start, end };
    if (
      !c.sessionId ||
      !c.threadId ||
      !nativeKey(basis) ||
      basis === "latest" ||
      !main.end ||
      compact ||
      !isNativeReportRange(nativeRange) ||
      main.firstSeq !== start ||
      main.key !== `main:${basis}` ||
      !nativeKey(main.thread) ||
      counts.get(basis) !== 1 ||
      c.workflows?.some((graph) => graph.runId === basis) ||
      (main.state !== "completed" &&
        main.state !== "interrupted" &&
        main.state !== "failed")
    )
      return [];
    const label = t("diagramNativeRange")
      .replace("{start}", String(start))
      .replace("{end}", String(end));
    const model =
      main.recipient?.source === "native" ? main.recipient.model : main.model;
    return [
      {
        value: JSON.stringify([c.sessionId, c.threadId, basis, start, end]),
        label: [
          label,
          isNativeModel(model) ? model : undefined,
          t(`instance_${main.state}`),
        ]
          .filter(Boolean)
          .join(" · "),
        basis,
        nativeRange,
      },
    ];
  });
}

type Props = {
  conversation: ConversationUiState;
  t: Text;
  api?: DiagramApi;
  disabled: boolean;
  pending: boolean;
  lock: (value: boolean) => void;
  onRequest: () => (snapshot?: DiagramSnapshot) => void;
};
export function DiagramGeneration({
  conversation: c,
  t,
  api,
  disabled,
  pending,
  lock,
  onRequest,
}: Props) {
  const [paths, change] = useState("");
  const [value, select] = useState("latest");
  const [error, fail] = useState<Parameters<Text>[0]>();
  const choices = nativeReportChoices(c, t);
  const choice = choices.find((item) => item.value === value);
  const missing = value !== "latest" && !choice;
  const { sessionId } = c;
  const unavailable = disabled || pending || !api || !sessionId;
  const generate = async () => {
    if (unavailable || missing || !sessionId || !api) return;
    const command = {
      type: "diagram.generate" as const,
      sessionId,
      basis: choice?.basis ?? "latest",
      ...(choice ? { nativeRange: choice.nativeRange } : {}),
      files: paths
        .split(/[,，]/)
        .map((x) => x.trim())
        .filter(Boolean),
    };
    if (!isDiagramCommand(command)) {
      fail("diagramInput");
      return;
    }
    const finish = onRequest();
    lock(true);
    fail(undefined);
    try {
      const result = await api(command);
      if (!result.ok || result.sessionId !== sessionId)
        fail(
          result.error?.code === "evidence_stale"
            ? "diagramBasisStale"
            : "diagramFailure",
        );
      else if (!choice) finish();
      else if (
        isDiagramSnapshot(result.diagramSnapshot) &&
        result.diagramSnapshot.basis === choice.basis
      )
        finish(result.diagramSnapshot);
      else fail("diagramSnapshotMissing");
    } catch {
      fail("diagramFailure");
    } finally {
      lock(false);
    }
  };
  return (
    <>
      {(choices.length > 0 || missing) && (
        <div className="diagram-basis">
          <small>{t("diagramBasis")}</small>
          <Dropdown
            label={t("diagramBasis")}
            disabled={unavailable}
            value={value}
            onChange={(id) => {
              select(id);
              fail(undefined);
            }}
            options={[
              { value: "latest", label: t("diagramLatest") },
              ...(missing
                ? [{ value, label: t("diagramMissingTurn"), disabled: true }]
                : []),
              ...choices,
            ]}
          />
          {missing ? (
            <small role="alert">{t("diagramMissingTurn")}</small>
          ) : (
            choice && <small>{t("diagramScopeNote")}</small>
          )}
        </div>
      )}
      <label>
        {t("diagramFiles")}
        <Input
          value={paths}
          maxLength={3000}
          disabled={pending}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      <Button disabled={unavailable || missing} onClick={() => void generate()}>
        {t(choice || missing ? "diagramGenerateTurn" : "diagramGenerate")}
      </Button>
      {error && <p role="alert">{t(error)}</p>}
    </>
  );
}
