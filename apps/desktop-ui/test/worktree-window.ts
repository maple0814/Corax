import { createElement as h, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type {
  CoraxCommand,
  CoraxCommandResultEnvelope,
  TreeList,
} from "@corax/protocol";
import {
  ProjectHost,
  type ProjectNavigation,
  type ProjectPort,
} from "../src/app/ProjectHost.js";
import type { useRunnerConversation } from "../src/app/use-conversation.js";
import { TreePicker } from "../src/features/worktrees/TreePicker.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";
import { StopRunner, reply } from "./run-stop-runner.js";
const head = "a".repeat(40),
  repository = "b".repeat(64),
  version = "c".repeat(64);
const main = { path: "/fixture/main", branch: "main", head };
const tree = { path: "/fixture/main-test", branch: "test", head };
class TreeRunner extends StopRunner {
  constructor(readonly path: string) {
    super();
  }
  override get workspace() {
    return this.path;
  }
  override get instanceId() {
    return this.path === main.path ? "primary" : "secondary";
  }
  override async restoreSession() {}
  refuse = false;
  wrong = false;
  nonGit = false;
  created = false;
  closes = 0;
  confirms = 0;
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    if (cmd.type === "desk.action") {
      const q = cmd.request;
      if (q.kind === "trees") {
        if (this.nonGit) return { ...reply, ok: false };
        const desk: TreeList = {
          kind: "trees",
          repository: this.wrong ? "0".repeat(64) : repository,
          root: this.path,
          trees:
            this.created || this.path === tree.path ? [main, tree] : [main],
          version,
          dirty: true,
        };
        return { ...reply, desk };
      }
      if (
        q.kind === "propose" &&
        q.revision.action === "worktree" &&
        q.revision.version === version &&
        q.revision.argument === "test"
      )
        return {
          ...reply,
          desk: { kind: "propose", digest: repository, summary: tree.path },
        };
      if (q.kind === "confirm" && q.digest === repository) {
        this.confirms++;
        this.created = true;
        return { ...reply, desk: { kind: "confirm", result: tree.path } };
      }
    }
    if (
      cmd.type === "session.close" &&
      cmd.sessionId === "s" &&
      cmd.historySource === "corax" &&
      cmd.threadId === "root"
    ) {
      this.closes++;
      return { ...reply, sessionId: "s", ok: !this.refuse };
    }
    return super.command(cmd);
  }
}
type Api = ReturnType<typeof useRunnerConversation>;
export async function verifyWorktrees(
  wait: (name: string, check: () => unknown) => Promise<void>,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("tree_scope");
  const a = new TreeRunner(main.path),
    b = new TreeRunner(tree.path);
  a.nonGit = true;
  let response = "cancel";
  const slot = { key: "dev-" + "b".repeat(32), path: b.path };
  const port: ProjectPort = {
    list: async () => [],
    client: (s) => (s ? b : a),
    add: async (expected) => {
      if (expected !== tree.path) throw Error("invalid_tree");
      if (response === "cancel") throw "workspace_selection_cancelled";
      if (response === "wrong") return { ...slot, path: "/fixture/wrong" };
      return slot;
    },
    close: async () => {
      throw Error("unexpected_close");
    },
  };
  const mount = document.createElement("div");
  document.body.append(mount);
  const root = createRoot(mount);
  let api!: Api, nav!: ProjectNavigation;
  const t = (k: TranslationKey) => translate("zh-CN", k);
  function View({ v, n }: { v: Api; n: ProjectNavigation }) {
    useLayoutEffect(() => {
      api = v;
      nav = n;
    });
    return n.active === "main" &&
      !v.conversation.sessionId &&
      v.draft === "pending A"
      ? h(TreePicker, {
          t,
          path: a.path,
          call: v.workspaceDesk,
          start: n.startTree!,
          hasDraft: true,
          close: () => {},
        })
      : null;
  }
  const find = (s: string) =>
    document.querySelector<HTMLButtonElement>(".tree-picker " + s);
  function click(s: string) {
    const node = find(s);
    if (!node || node.disabled) throw Error("tree_button");
    flushSync(() => node.click());
  }
  const message = (k: TranslationKey) =>
    !nav.pending && find("[role=alert]")?.textContent === t(k);
  try {
    root.render(h(ProjectHost, { port, render: (v, n) => h(View, { v, n }) }));
    await wait(
      "tree_source",
      () =>
        api?.runnerState === "ready" &&
        api.conversation.sessionId === "s" &&
        !nav.pending,
    );
    await api.newConversation();
    await wait("tree_new", () => !api.conversation.sessionId);
    flushSync(() => api.setDraft("pending A"));
    await wait(
      "tree_nongit",
      () => message("deskNotGit") && find(".tree-current:enabled"),
    );
    a.nonGit = false;
    click("header button:first-of-type");
    await wait("tree_input", () => find("input:enabled"));
    const input = find("input")!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "test");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("tree_preview", () => find(".tree-primary:enabled"));
    click(".tree-primary");
    await wait("tree_proposal", () => find("pre")?.textContent === tree.path);
    if (a.created || a.confirms) throw Error("tree_premature");
    click(".tree-primary");
    await wait(
      "tree_created",
      () => find(".tree-target:enabled") && find("[role=status]"),
    );
    click(".tree-target");
    await wait("tree_cancel", () => message("treeCancelled"));
    response = "wrong";
    click(".tree-target");
    await wait("tree_wrong", () => message("treeChanged"));
    response = "accept";
    b.wrong = true;
    click(".tree-target");
    await wait(
      "tree_repo",
      () => nav.rows.length === 2 && message("treeChanged"),
    );
    if (b.closes || api.draft !== "pending A") throw Error("tree_crossed");
    b.wrong = false;
    b.refuse = true;
    click(".tree-target");
    await wait("tree_refused", () => message("treeFailed") && b.closes === 1);
    b.refuse = false;
    click(".tree-target");
    await wait(
      "tree_open",
      () =>
        nav.active === slot.key && !nav.pending && api.workspace === tree.path,
    );
    if (
      api.draft ||
      api.conversation.sessionId ||
      api.conversation.messages.length ||
      b.generation !== 1 ||
      Number(a.confirms) !== 1 ||
      Number(b.closes) !== 2 ||
      a.unexpected ||
      b.unexpected ||
      a.sent.length ||
      b.sent.length
    )
      throw Error("tree_selection");
    flushSync(() => api.setDraft("pending B"));
    flushSync(() => nav.activate("main"));
    await wait(
      "tree_back",
      () =>
        api.workspace === main.path &&
        api.draft === "pending A" &&
        find(".tree-target:enabled"),
    );
    click(".tree-target");
    await wait("tree_occupied", () => message("treeBusy"));
    flushSync(() => nav.activate(slot.key));
    await wait(
      "tree_protected",
      () => api.workspace === tree.path && api.draft === "pending B",
    );
  } finally {
    root.unmount();
    mount.remove();
  }
}
