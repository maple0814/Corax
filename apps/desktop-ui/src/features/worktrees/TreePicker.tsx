import { useEffect, useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import type { DeskResult, TreeList, WorkEnvironment } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
import { Icon } from "../../components/Icon.js";
import { Modal } from "../../components/ui/Modal.js";
import { sameProject } from "../../runner/workspace.js";
import type { CallDesk } from "../composer/desk-client.js";
import { matchesTree, type StartTree } from "./launch.js";
import "./picker.css";
type Proposal = Extract<DeskResult, { kind: "propose" }>;
type Props = Localized & {
  path: string;
  call: CallDesk;
  start: StartTree;
  close: () => void;
  hasDraft: boolean;
  step?: import("./step-proposal.js").StepProposal;
};
export function TreePicker({
  t,
  path,
  call,
  start,
  close,
  hasDraft,
  step,
}: Props) {
  const [destination, select] = useState<WorkEnvironment>();
  const [data, set] = useState<TreeList>();
  const [name, edit] = useState("");
  const [proposal, preview] = useState<Proposal>();
  const [created, receipt] = useState<string>();
  const [error, fail] = useState<TranslationKey>();
  const [pending, wait] = useState(false);
  const [refresh, bump] = useState(0);
  const active = useRef(false),
    lock = useRef(false);
  const current = data?.trees.find((tree) => sameProject(tree.path, path));
  useEffect(() => {
    active.current = true;
    let live = true;
    set(undefined);
    fail(undefined);
    preview(undefined);
    select(undefined);
    void call({ kind: "trees" })
      .then((list) => {
        if (!sameProject(list.root, path)) throw Error("desk_scope");
        if (live) set(list);
      })
      .catch(() => {
        if (live) fail("deskNotGit");
      });
    return () => {
      live = false;
      active.current = false;
    };
  }, [call, path, refresh]);
  async function run(action: () => Promise<void>, confirm = false) {
    if (lock.current || !data) return;
    lock.current = true;
    wait(true);
    fail(undefined);
    try {
      await action();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      fail(
        code === "desk_conflict"
          ? "treeConflict"
          : code === "desk_busy"
            ? "treeBusy"
            : code === "desk_scope"
              ? "treeNameInvalid"
              : confirm
                ? "deskUnknown"
                : "treeFailed",
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function open(tree: WorkEnvironment) {
    if (!data) return;
    const target = { ...tree, repository: data.repository };
    void run(async () => {
      const fresh = await call({ kind: "trees" });
      if (!active.current) return;
      if (!sameProject(path, fresh.root) || !matchesTree(target, fresh))
        return fail("treeChanged");
      const result = await start(
        target,
        step ? { proposal: step, current: () => active.current } : undefined,
      );
      if (result === "opened") close();
      else fail(result === "cancelled" ? "treeCancelled" : result);
    });
  }
  function propose() {
    if (!data || !name.trim()) return;
    void run(async () => {
      const approved = await call({
        kind: "propose",
        revision: {
          action: "worktree",
          version: data.version,
          argument: name.trim(),
          paths: [],
        },
      });
      preview(approved);
    });
  }
  function confirm() {
    if (!proposal || !current || !data) return;
    void run(async () => {
      preview(undefined);
      const result = await call({ kind: "confirm", digest: proposal.digest });
      receipt(result.result);
      edit("");
      const list = await call({ kind: "trees" }).catch(() => undefined);
      if (!list) return fail("treeRefreshCreated");
      if (
        !sameProject(list.root, path) ||
        !matchesTree(
          {
            repository: data.repository,
            branch: name.trim(),
            head: current.head,
            path: result.result,
          },
          list,
        )
      )
        return fail("treeChanged");
      set(list);
    }, true);
  }
  return (
    <Modal
      open
      className="tree-picker"
      label={t("deskChooseTree")}
      onDismiss={() => {
        if (!lock.current) close();
      }}
    >
      <header>
        <Icon name="branch" />
        <strong>{t("deskChooseTree")}</strong>
        <Button
          className="icon-button"
          aria-label={t("deskRefresh")}
          disabled={pending}
          onClick={() => bump((n) => n + 1)}
        >
          <Icon name="reconnect" size={15} />
        </Button>
        <Button
          className="icon-button"
          aria-label={t("close")}
          disabled={pending}
          onClick={close}
        >
          <Icon name="close" size={16} />
        </Button>
      </header>
      <div className="tree-content" aria-busy={pending}>
        <Button
          className="tree-row tree-current"
          disabled={pending}
          onClick={close}
        >
          <Icon name="check" />
          <span>
            <strong>
              {t("deskCurrent")}
              {current?.branch ? ` · ${current.branch}` : ""}
            </strong>
            <small dir="auto">{path}</small>
          </span>
          <code>{current?.head.slice(0, 9)}</code>
        </Button>
        {!data && !error && <p role="status">{t("treeReading")}</p>}
        {error && <p role="alert">{t(error)}</p>}
        {created && (
          <p role="status">
            {t("treeCreated")} <bdi>{created}</bdi>
          </p>
        )}
        {data && current && (
          <>
            {hasDraft && <p>{t("treeDraft")}</p>}
            {step && destination ? (
              <section>
                <strong>{t("treeStepDraft")}</strong>
                <p>{t("treeStepReview")}</p>
                <p>
                  <bdi>{destination.path}</bdi> ·{" "}
                  <bdi>{destination.branch || t("treeDetached")}</bdi> ·{" "}
                  <code>{destination.head.slice(0, 12)}</code>
                </p>
                <pre dir="auto">{step.draft}</pre>
                <div className="tree-controls">
                  <Button disabled={pending} onClick={() => select(undefined)}>
                    {t("treeBack")}
                  </Button>
                  <Button
                    className="tree-primary"
                    disabled={pending}
                    onClick={() => open(destination)}
                  >
                    {t("treeStepConfirm")}
                  </Button>
                </div>
              </section>
            ) : proposal ? (
              <section>
                <strong>{t("deskApprove")}</strong>
                <pre>{proposal.summary}</pre>
                <div className="tree-controls">
                  <Button disabled={pending} onClick={() => preview(undefined)}>
                    {t("treeBack")}
                  </Button>
                  <Button
                    className="tree-primary"
                    disabled={pending}
                    onClick={confirm}
                  >
                    {t("treeConfirm")}
                  </Button>
                </div>
              </section>
            ) : (
              <>
                <section>
                  <strong>{t("treeExisting")}</strong>
                  {data.trees.length === 1 && <p>{t("treeNone")}</p>}
                  {data.trees
                    .filter((tree) => !sameProject(path, tree.path))
                    .map((tree) => (
                      <Button
                        key={tree.path}
                        className="tree-row tree-target"
                        disabled={pending}
                        onClick={() => (step ? select(tree) : open(tree))}
                      >
                        <Icon name="branch" size={15} />
                        <span>
                          <strong dir="auto">
                            {tree.branch || t("treeDetached")}
                          </strong>
                          <small dir="auto">{tree.path}</small>
                        </span>
                        <code>{tree.head.slice(0, 9)}</code>
                        <Icon name="right" size={14} />
                      </Button>
                    ))}
                </section>
                <section>
                  <strong>{t("desk_worktree")}</strong>
                  <p>{t("deskTreeHint")}</p>
                  {data.dirty && <p>{t("treeDirty")}</p>}
                  <div className="tree-controls">
                    <Input
                      value={name}
                      maxLength={96}
                      disabled={pending}
                      placeholder={t("deskBranch")}
                      aria-label={t("deskBranch")}
                      onChange={(e) => edit(e.currentTarget.value)}
                    />
                    <Button
                      className="tree-primary"
                      disabled={pending || !name.trim()}
                      onClick={propose}
                    >
                      {t("treePreview")}
                    </Button>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
