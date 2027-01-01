import { isCliAgent, runtimeNames } from "@corax/protocol";
import {
  formatTurnDuration,
  turnDurationMilliseconds,
} from "../conversation/turn-timing.js";
import { useState, useRef, useEffect } from "react";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type {
  Localized,
  LocalizedView,
  Workspace,
  WorkPanel,
} from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import type { MonitorApi } from "../workbench/AgentMonitor.js";
import { instanceTree } from "../workbench/instance-tree.js";
import { instanceModel, instanceStatus } from "../workbench/instance-label.js";
import { agentAddress, panels } from "./resources.js";
import type { DeskControl } from "../composer/desk-control.js";
import { parsePatch } from "../composer/review-lines.js";
import { useDesk } from "./use-desk.js";

type Props = LocalizedView & {
  c: ConversationUiState;
  api: MonitorApi;
  project?: Workspace;
  stats?: NonNullable<DeskControl["snapshot"]>["stats"];
  panel: (p?: WorkPanel) => void;
};
function Elapsed({
  timing,
  running,
  language,
}: {
  timing: ConversationUiState["turnTimings"][number];
  running: boolean;
  language: LocalizedView["language"];
}) {
  const [now, clock] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => clock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const elapsed = turnDurationMilliseconds(timing, now, running);
  return elapsed === undefined ? null : (
    <small>{formatTurnDuration(elapsed, language)}</small>
  );
}
export function Overview({
  t,
  c,
  api,
  project,
  stats,
  panel,
  language,
}: Props) {
  const desk = useDesk();
  const container = useRef<HTMLDivElement>(null);
  const live = api.connected && !api.replaying;
  const pending = c.approvals.filter(
    (a) => a.status === "requested" && a.turnId === c.turnId,
  );
  const question = c.userInputs.find(
    (q) => q.status === "pending" && q.turnId === c.turnId,
  );
  const plan = c.plans?.at(-1);
  const review =
    plan &&
    !plan.review &&
    !c.invalidPlan &&
    plan.revision.sessionId === c.sessionId;
  const count = pending.length + Number(!!question) + Number(!!review);
  const target = pending[0]
    ? '.approval-card[data-approval-id="' +
      CSS.escape(pending[0].approvalId) +
      '"]'
    : question
      ? ".user-input-card"
      : review
        ? '.plan-sheet[data-revision-id="' +
          CSS.escape(plan.revision.revisionId) +
          '"]'
        : "";
  const [missing, setMissing] = useState("");
  function locate() {
    const host = container.current?.closest(".corax-main");
    const card = host?.querySelector<HTMLElement>(target);
    if (!host || !card) {
      setMissing(target);
      return;
    }
    if (desk?.state.wide || host.clientWidth <= 850) panel();
    requestAnimationFrame(() => {
      if (!card.isConnected) return;
      card.tabIndex = -1;
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "center" });
    });
  }
  const latest = c.turnTimings.at(-1);
  const turn = c.turnId ?? latest?.turnId;
  const running = ["running", "starting", "interrupt_requested"].includes(
    c.turnStatus,
  );
  const tree = instanceTree(c.instances ?? []);
  const rows = tree.order.filter(
    (x) => !x.end || (!!turn && (x.turn === turn || x.root === turn)),
  );
  const resources = api.resources?.status?.resources;
  const [chosenTurn, chooseTurn] = useState<string>();
  const stat =
    stats?.find((s) => s.turn === chosenTurn) ??
    stats?.find((s) => s.turn === turn) ??
    stats?.[0];
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  async function diff() {
    const call = api.resources?.call;
    if (!call || !desk || !stat || !c.sessionId || busy) return;
    setBusy(true);
    setError(false);
    try {
      const { changes } = await call({
        kind: "review",
        group: c.sessionId,
        turn: stat.turn,
      });
      if (container.current?.isConnected) desk.showDiff(stat.turn, changes);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  function link(id: WorkPanel, n?: number) {
    return (
      <Button type="button" onClick={() => panel(id)}>
        <Icon name={panels[id][0]} size={15} />
        <span>{t(panels[id][2])}</span>
        {n !== undefined && <small>{n}</small>}
        <Icon name="right" size={14} />
      </Button>
    );
  }
  return (
    <div className="session-overview" ref={container}>
      {count > 0 && (
        <section className="overview-attention">
          <strong>
            {t("refreshAction")} · {count}
          </strong>
          <Button disabled={!live} onClick={locate}>
            <span>
              {t(
                pending.length
                  ? "approvalRequested"
                  : question
                    ? "refreshInput"
                    : "deskReviewDue",
              )}
            </span>
            <Icon name="right" />
          </Button>
          {(!live || missing === target) && <small>{t("deskUnknown")}</small>}
        </section>
      )}
      {(turn || rows.length > 0) && (
        <section>
          <strong>
            {t(running ? "refreshNow" : "refreshRound")}
            {latest && latest.turnId === turn && (
              <Elapsed
                timing={latest}
                running={running && live}
                language={language}
              />
            )}
          </strong>
          {rows.slice(0, 8).map((item) => {
            const address = agentAddress(item);
            return (
              <Button
                key={item.key}
                style={{
                  paddingInlineStart:
                    6 + Math.min(3, tree.depth.get(item.key) ?? 0) * 12,
                }}
                onClick={() =>
                  address && desk ? desk.navigate(address) : panel("agents")
                }
              >
                <Icon name="robot" size={15} />
                <span>{item.fact?.stepId ?? instanceModel(item, rows)}</span>
                <small>{instanceStatus(t, item, live)}</small>
              </Button>
            );
          })}
          {link("agents")}
        </section>
      )}
      {project && (
        <section>
          <strong>{t("refreshProject")}</strong>
          <div>
            <Icon name="folder" size={15} />
            <span>{project.name}</span>
            <small>{project.gitBranch}</small>
          </div>
          {stats && stats.length > 1 && (
            <Disclosure className="overview-turns">
              <DisclosureTitle>
                {t("refreshTurn")} · {stat?.turn.slice(-8)}
              </DisclosureTitle>
              {stats.map((entry) => (
                <Button
                  type="button"
                  key={entry.turn}
                  disabled={busy}
                  title={entry.turn}
                  aria-pressed={stat === entry}
                  onClick={() => {
                    chooseTurn(entry.turn);
                    setError(false);
                  }}
                >
                  <span>{entry.turn.slice(-8)}</span>
                  <small>
                    {t("refreshDiff")} · {entry.count}
                  </small>
                </Button>
              ))}
            </Disclosure>
          )}
          {stat && (
            <Button
              onClick={() => void diff()}
              disabled={!live || busy || !api.resources?.call}
            >
              <Icon name="changes" size={15} />
              <span>
                {t(
                  stat.turn === turn || chosenTurn === stat.turn
                    ? "refreshDiff"
                    : "refreshPrevious",
                )}{" "}
                · {stat.count}
                {stat.partial ? "…" : ""}
              </span>
              <small className="add">+{stat.added}</small>
              <small className="remove">−{stat.removed}</small>
            </Button>
          )}
          {error && <small role="alert">{t("deskNoSnapshot")}</small>}
          {!stat && c.sessionId && link("evidence")}
        </section>
      )}
      {c.sessionId && (
        <section>
          {c.activities.length > 0 && link("activity", c.activities.length)}
          {link("context")}
        </section>
      )}
      {!!resources?.length && (
        <section>
          <strong>{t("refreshResources")}</strong>
          <Button onClick={() => panel("agents")}>
            <Icon name="activity" size={15} />
            <span>
              {[
                ...new Set(
                  resources.map((r) =>
                    isCliAgent(r.kind)
                      ? runtimeNames[r.kind]
                      : t(`managed_${r.kind}`),
                  ),
                ),
              ].join(" · ")}
            </span>
            <small>{live ? resources.length : t("deskUnknown")}</small>
            <Icon name="right" size={14} />
          </Button>
        </section>
      )}
    </div>
  );
}
export function InlineDiff({ t }: Localized) {
  const desk = useDesk();
  const snapshot = desk?.state.diff;
  if (!snapshot) return <p>{t("deskNoSnapshot")}</p>;
  const { turn, changes } = snapshot;
  const file =
    changes.files.find((f) => f.path === snapshot.file) ?? changes.files[0];
  return (
    <section className="inline-diff">
      <strong>
        {t("refreshTurn")} · {turn.slice(-8)}
      </strong>
      <small>
        {t("deskSource")} · {changes.head.slice(0, 8)}
      </small>
      {changes.partial && <small>{t("reviewIncomplete")}</small>}
      {changes.files.map((entry) => (
        <Button
          key={entry.path}
          aria-pressed={entry === file}
          onClick={() => desk?.showDiff(turn, changes, entry.path)}
        >
          <span>{entry.path}</span>
          <small className="add">+{entry.added}</small>
          <small className="remove">−{entry.removed}</small>
        </Button>
      ))}
      {!file ? (
        <p>{t(changes.partial ? "reviewIncomplete" : "deskClean")}</p>
      ) : file.binary ? (
        <p>{t("deskBinary")}</p>
      ) : !file.patch ? (
        <p>{t("deskNoSnapshot")}</p>
      ) : (
        <pre key={file.path} aria-label={file.path}>
          {parsePatch(file.patch).map((row) => (
            <span key={row.index} className={row.kind}>
              <em>{row.old ?? " "}</em>
              <em>{row.next ?? " "}</em>
              {row.text}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
    </section>
  );
}
