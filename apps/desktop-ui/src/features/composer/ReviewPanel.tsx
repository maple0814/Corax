import { useState, useEffect } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import type {
  ChangeSet,
  DeskResult,
  GitAction,
  Implementation,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { CallDesk } from "./desk-client.js";
import type { MaterialsControl } from "./use-materials.js";
import { Icon } from "../../components/Icon.js";
import "./review.css";
import { Patch } from "./Patch.js";
import { describeFiles } from "./review-lines.js";
import { Deliveries } from "./Deliveries.js";
import {
  isMaterials,
  type ContextReference,
  type Layer,
} from "@corax/protocol";
type Props = Localized & {
  call: CallDesk;
  materials: MaterialsControl;
  busy: boolean;
  close: () => void;
  openTree: (path: string) => void;
  editor?: import("@corax/protocol").Editor;
  path: string;
  group?: string;
  thread?: string;
  initialTurn?: string;
  initialFile?: string;
  turn?: string;
  reports?: Implementation[];
};
export function ReviewPanel({
  call,
  t,
  materials,
  busy,
  close,
  openTree,
  editor,
  path,
  group,
  turn,
  thread,
  initialTurn,
  initialFile,
  reports,
}: Props) {
  const [changes, set] = useState<ChangeSet>();
  const [version, refresh] = useState(0);
  const [selected, choose] = useState<string[]>([]);
  const [view, focus] = useState("");
  const [proposal, preview] =
    useState<Extract<DeskResult, { kind: "propose" }>>();
  const [pending, wait] = useState(false);
  const [error, fail] = useState<Parameters<typeof t>[0]>();
  const [receipt, done] = useState<string>();
  const [message, write] = useState("");
  const [branch, name] = useState("");
  const [base, baseName] = useState("main");
  const [layer, setLayer] = useState<Layer>();
  const [compareBase, compare] = useState("");
  const [comparison, show] =
    useState<Extract<DeskResult, { kind: "compare" }>>();
  const [ledger, bump] = useState(0);
  const [period, periodChange] = useState<
    "workspace" | "conversation" | "turn" | "original" | "compare"
  >(initialTurn ? "turn" : "workspace");
  useEffect(() => {
    let active = true;
    set(undefined);
    fail(undefined);
    preview(undefined);
    choose([]);
    focus(period === "turn" ? (initialFile ?? "") : "");
    show(undefined);
    if (period === "compare") {
      void call({ kind: "compare", base: compareBase })
        .then((r) => {
          if (active) {
            show(r);
            set(r.changes);
          }
        })
        .catch(() => {
          if (active) fail("reviewCompareError");
        });
      return () => {
        active = false;
      };
    }
    if (period !== "workspace" && (!group || (period === "turn" && !turn))) {
      fail("deskNoSnapshot");
      return;
    }
    void call(
      period === "workspace"
        ? { kind: "review", ...(layer ? { layer } : {}) }
        : {
            kind: "review",
            group,
            ...(period === "turn"
              ? { turn }
              : period === "original"
                ? { original: true as const }
                : {}),
          },
    )
      .then((r) => {
        if (active) set(r.changes);
      })
      .catch(() => {
        if (active)
          fail(period === "workspace" ? "deskNotGit" : "deskNoSnapshot");
      });
    return () => {
      active = false;
    };
  }, [call, version, period, group, turn, initialFile, layer, compareBase]);
  const checks =
    reports
      ?.filter(
        (r) =>
          r.sessionId === group &&
          (period === "conversation" ||
            (period === "turn" && r.basis === turn)),
      )
      .flatMap((r) =>
        r.tests === "unknown"
          ? []
          : r.tests.map((test) => ({ ...test, id: r.id })),
      )
      .slice(-12) ?? [];
  const file = changes?.files.find((f) => f.path === view);
  const chosen = changes?.files.filter((f) => selected.includes(f.path)) ?? [];
  const mixed = chosen.some(
    (f) => f.status !== "??" && f.status.trim().length > 1,
  );
  const conflict = changes?.files.some(
    (f) => ["AA", "DD"].includes(f.status) || f.status.includes("U"),
  );
  const disabled =
    !thread ||
    !group ||
    !!conflict ||
    busy ||
    pending ||
    !changes ||
    period !== "workspace";
  function issue(e: unknown) {
    if (e instanceof Error) {
      if (e.message === "desk_protected") return fail("reviewProtected");
      if (e.message === "desk_diverged") return fail("reviewDiverged");
      if (e.message === "desk_unmerged") return fail("reviewUnmerged");
      if (e.message === "desk_busy") return fail("reviewBusy");
      if (e.message === "desk_scope") return fail("reviewScope");
    }
    fail(
      e instanceof Error && e.message === "desk_conflict"
        ? "deskConflict"
        : e instanceof Error && e.message === "desk_unknown"
          ? "deskUnknown"
          : "deskUnavailable",
    );
  }
  async function propose(
    action: GitAction,
    argument = "",
    paths: string[] = [],
  ) {
    if (disabled || !changes || !group || !thread) return;
    wait(true);
    done(undefined);
    fail(undefined);
    try {
      preview(
        await call({
          kind: "propose",
          revision: {
            source: { group, thread },
            action,
            argument,
            paths,
            version: changes.version,
          },
        }),
      );
    } catch (e) {
      issue(e);
    } finally {
      wait(false);
    }
  }
  async function confirm() {
    if (disabled || !proposal) return;
    wait(true);
    preview(undefined);
    try {
      const r = await call({ kind: "confirm", digest: proposal.digest });
      done(r.result);
      write("");
      refresh((x) => x + 1);
    } catch (e) {
      if (
        e instanceof Error &&
        [
          "desk_busy",
          "desk_conflict",
          "desk_scope",
          "desk_unmerged",
          "desk_diverged",
          "desk_protected",
        ].includes(e.message)
      )
        issue(e);
      else fail("deskUnknown");
    } finally {
      bump((n) => n + 1);
      wait(false);
    }
  }
  return (
    <aside className="review-panel" aria-label={t("deskReview")}>
      <header>
        <strong>{t("deskReview")}</strong>
        <Button
          aria-label={t("deskRefresh")}
          disabled={pending}
          onClick={() => refresh((n) => n + 1)}
        >
          <Icon name="reconnect" />
        </Button>
        <Button aria-label={t("close")} onClick={close}>
          <Icon name="close" />
        </Button>
      </header>
      <div className="review-actions">
        {(["workspace", "original", "conversation", "turn"] as const).map(
          (key) => (
            <Button
              key={key}
              aria-pressed={period === key}
              disabled={
                pending ||
                (key === "turn" ? !turn : key !== "workspace" ? !group : false)
              }
              onClick={() => periodChange(key)}
            >
              {t(key === "original" ? "deskOriginal" : `desk_${key}`)}
            </Button>
          ),
        )}
      </div>
      {period === "workspace" && !proposal && (
        <div className="review-actions">
          {([undefined, "staged", "unstaged"] as const).map((l) => (
            <Button
              key={l ?? "all"}
              disabled={pending}
              aria-pressed={layer === l}
              onClick={() => setLayer(l)}
            >
              {t(
                l === "staged"
                  ? "reviewStaged"
                  : l
                    ? "reviewUnstaged"
                    : "reviewAll",
              )}
            </Button>
          ))}
        </div>
      )}
      {comparison && (
        <section>
          <strong>
            {comparison.base} ({comparison.oid.slice(0, 8)}) →{" "}
            {comparison.changes.branch}
          </strong>
          <small>
            {t("reviewAhead")} {comparison.ahead} · {t("reviewBehind")}{" "}
            {comparison.behind} · {t("reviewAncestor")}{" "}
            {comparison.ancestor.slice(0, 8)}
          </small>
          <small>{t("reviewLocal")}</small>
        </section>
      )}
      {period === "workspace" && conflict && (
        <p role="alert">{t("reviewUnmerged")}</p>
      )}
      {error && <p role="alert">{t(error)}</p>}
      {receipt !== undefined && (
        <p role="status">
          {t("deskDone")} {receipt}
        </p>
      )}
      {proposal ? (
        <section>
          <strong>{t("deskApprove")}</strong>
          <pre>{proposal.summary}</pre>
          <div className="review-actions">
            <Button onClick={() => preview(undefined)}>{t("close")}</Button>
            <Button disabled={disabled} onClick={confirm}>
              {t("deskConfirm")}
            </Button>
          </div>
        </section>
      ) : (
        changes && (
          <>
            <small>
              {changes.files.length} {t("reviewFiles")} · +
              {changes.files.reduce((sum, f) => sum + f.added, 0)} −
              {changes.files.reduce((sum, f) => sum + f.removed, 0)} ·{" "}
              {changes.branch} · {changes.head.slice(0, 10)} · {t("deskSource")}
            </small>
            {(period === "conversation" || period === "turn") && (
              <section>
                <strong>{t("deskChecks")}</strong>
                {checks.length ? (
                  checks.map((c) => (
                    <small key={c.id + ":" + c.seq}>
                      #{c.seq} · {c.path} · {t("deskExit")} {c.exitCode}
                    </small>
                  ))
                ) : (
                  <small>{t("deskNoChecks")}</small>
                )}
              </section>
            )}
            {changes.partial && <p role="status">{t("deskPartial")}</p>}
            {!changes.partial && !changes.files.length && (
              <p>{t("deskClean")}</p>
            )}
            {changes.files.map((f) => (
              <div className="review-file" key={f.path}>
                {period === "workspace" && (
                  <Button
                    disabled={pending || !!f.prior}
                    aria-label={t("deskSelect") + " " + f.path}
                    aria-pressed={selected.includes(f.path)}
                    onClick={() =>
                      choose((prev) =>
                        prev.includes(f.path)
                          ? prev.filter((x) => x !== f.path)
                          : [...prev, f.path],
                      )
                    }
                  >
                    {selected.includes(f.path) ? "☑" : "☐"}
                  </Button>
                )}
                <Button
                  onClick={() => focus(f.path === view ? "" : f.path)}
                  aria-expanded={f.path === view}
                >
                  <code>{f.status}</code> {f.prior ? f.prior + " → " : ""}
                  {f.path}
                </Button>
                <small>
                  +{f.added} −{f.removed}
                </small>
              </div>
            ))}
            {file && (
              <Patch
                key={file.digest + file.path}
                file={file}
                launch={(line) =>
                  void call({
                    kind: "openLocal",
                    path: file.path,
                    line,
                    editor: editor ?? "system",
                  }).catch(() => fail("studioFailure"))
                }
                t={t}
                add={(text) => {
                  const item: ContextReference = {
                    version: 1,
                    kind: "message",
                    label: t("deskReview"),
                    text: JSON.stringify({
                      path: file.path,
                      version: changes.version,
                      head: changes.head,
                      scope: period,
                      layer: period === "workspace" ? layer : undefined,
                      turn: period === "turn" ? turn : undefined,
                      text,
                    }),
                  };
                  if (!isMaterials([...materials.items, item])) {
                    fail("reviewTooLarge");
                    return;
                  }
                  materials.add([item]);
                  close();
                }}
              />
            )}
            {period === "workspace" && (
              <>
                {mixed && <small>{t("reviewMixed")}</small>}
                {!!selected.length && (
                  <section>
                    <div className="review-actions">
                      {(["stage", "unstage", "restore"] as const).map((op) => (
                        <Button
                          key={op}
                          disabled={
                            disabled ||
                            (layer === "staged" && op === "stage") ||
                            (layer === "unstaged" && op === "unstage") ||
                            chosen.some((f) =>
                              op === "restore"
                                ? f.status !== " M" || f.binary || !f.patch
                                : op === "stage"
                                  ? f.status[1] === " "
                                  : f.status === "??" || f.status[0] === " ",
                            )
                          }
                          onClick={() => propose(op, "", selected)}
                        >
                          {t(`desk_${op}`)}
                        </Button>
                      ))}
                    </div>
                    <Input
                      placeholder={t("deskSummary")}
                      aria-label={t("deskSummary")}
                      value={message}
                      onChange={(e) => write(e.target.value)}
                    />
                    <div className="review-actions">
                      <Button
                        onClick={() =>
                          write(describeFiles(chosen, t("deskGenerate")))
                        }
                      >
                        {t("deskSuggest")}
                      </Button>
                      <Button
                        disabled={
                          disabled ||
                          mixed ||
                          chosen.some((f) => f.status === "??") ||
                          !message.trim()
                        }
                        onClick={() => propose("commit", message, selected)}
                      >
                        {t("desk_commit")} ({selected.length})
                      </Button>
                    </div>
                  </section>
                )}
                <section>
                  <strong>{t("deskTrees")}</strong>
                  <small>
                    {t("deskCurrent")} · {path}
                  </small>
                  <small>{t("deskTreeHint")}</small>
                  {changes.trees.map((tree) => (
                    <div className="review-tree" key={tree.path}>
                      <code>
                        {tree.branch} · {tree.head.slice(0, 8)}
                      </code>
                      <small>{tree.path}</small>
                      {tree.path !== path && (
                        <div className="review-actions">
                          <Button
                            onClick={() => openTree(tree.path)}
                            disabled={pending}
                          >
                            {t("deskOpen")}
                          </Button>
                          <Button
                            disabled={disabled || !tree.branch}
                            onClick={() => propose("merge", tree.branch)}
                          >
                            {t("desk_merge")}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                  <Input
                    value={branch}
                    onChange={(e) => name(e.target.value)}
                    placeholder={t("deskBranch")}
                    aria-label={t("deskBranch")}
                  />
                  <Button
                    disabled={disabled || !branch}
                    onClick={() => propose("worktree", branch)}
                  >
                    {t("desk_worktree")}
                  </Button>
                </section>
                <section>
                  <Input
                    value={base}
                    onChange={(e) => baseName(e.target.value)}
                    aria-label={t("deskBase")}
                  />
                  <div className="review-actions">
                    <Button
                      disabled={pending || !base.trim()}
                      onClick={() => {
                        compare(base.trim());
                        periodChange("compare");
                      }}
                    >
                      {t("reviewCompare")}
                    </Button>
                    <Button disabled={disabled} onClick={() => propose("push")}>
                      {t("desk_push")}
                    </Button>
                    <Button
                      disabled={disabled || !base}
                      onClick={() => propose("pr", base)}
                    >
                      {t("desk_pr")}
                    </Button>
                  </div>
                </section>
              </>
            )}
          </>
        )
      )}
      {group && thread && !proposal && (
        <Deliveries
          t={t}
          group={group}
          thread={thread}
          call={call}
          epoch={ledger + version}
        />
      )}
    </aside>
  );
}
