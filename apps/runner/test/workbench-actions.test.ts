import { fixtureLink } from "./fixtures/filesystem-link.js";
import { createDevInstance } from "../src/isolation/manifest.js";
import { createRunnerAssetRegistry } from "../src/server/runner-assets.js";
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { Git } from "../src/workbench/git.js";
import { Repository } from "../src/workbench/repository.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { setup } from "./fixtures/continuity.js";
import {
  isDeskRequest,
  isDeskResult,
  type DeskRequest,
  type GitAction,
} from "@corax/protocol";
test("workbench: local fork is independent after restart, has no carrier, excludes later answers and recovers a paused queue", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const request = async (request: DeskRequest) => {
    assert(isDeskRequest(request));
    const result = await r.send({ type: "desk.action", request });
    assert(result.ok, JSON.stringify(result.error));
    assert(isDeskResult(result.desk));
    return result.desk;
  };
  for (const text of ["alpha", "bravo"]) {
    const { turnId } = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId: group,
      messageId: text,
      text,
    });
    assert(turnId);
    const threadId = r.store.bindings.latest(group)!.nativeId;
    r.notify("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: "a",
      delta: text + "-response",
    });
    r.finish(threadId, turnId);
  }
  const page = r.store.transcriptPage(f.workspace, group, thread);
  const anchor = {
    group,
    thread,
    message: page.messages[1].id,
    seq: page.messages[1].firstSeq,
  };
  const fork = await request({ kind: "fork", anchor, mode: "branch" });
  assert(fork.kind === "fork");
  assert.notEqual(fork.group, group);
  assert(!r.store.bindings.latest(fork.group));
  const items = [
    { id: "queued", text: "next", materials: [], target: "original" },
  ];
  await request({
    kind: "save",
    group: fork.group,
    thread: fork.thread,
    revision: 0,
    items,
  });
  assert(
    !(
      await r.send({
        type: "desk.action",
        request: {
          kind: "save",
          group: fork.group,
          thread: fork.thread,
          revision: 0,
          items: [],
        },
      })
    ).ok,
  );
  r.close();
  r = f.launch();
  const restored = await request({
    kind: "load",
    group: fork.group,
    thread: fork.thread,
  });
  assert(restored.kind === "load");
  assert.deepEqual(restored.items, items);
  assert.deepEqual(restored.parent, anchor);
  const messages = r.store.transcriptPage(
    f.workspace,
    fork.group,
    fork.thread,
  ).messages;
  assert.deepEqual(
    messages.map((m) => m.text),
    ["alpha", "alpha-response"],
  );
  const next = await r.send({
    type: "turn.send",
    sessionId: fork.group,
    historySource: "corax",
    messageId: "continued",
    text: "continue",
  });
  assert(next.ok, JSON.stringify(next.error));
  assert.match(f.agent.prompts.at(-1)!, /alpha-response/);
  assert.doesNotMatch(f.agent.prompts.at(-1)!, /bravo/);
});
test("workbench: nested branches use the exact member of a shared-sequence batch and retain truncation", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const { turnId } = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: group,
    messageId: "long",
    text: "first question",
  });
  assert(turnId);
  const threadId = r.store.bindings.latest(group)!.nativeId;
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "a",
    delta: "long answer".repeat(820),
  });
  r.finish(threadId, turnId);
  const at = async (
    group: string,
    thread: string,
    seq: number,
    message: string,
  ) =>
    r.send({
      type: "desk.action",
      request: {
        kind: "fork",
        mode: "branch",
        anchor: { group, thread, seq, message },
      },
    });
  const last = r.store
    .transcriptPage(f.workspace, group, thread)
    .messages.at(-1)!;
  const child = (await at(group, thread, last.firstSeq, last.id)).desk;
  assert(child?.kind === "fork" && child.truncated);
  const [user, reply] = r.store.transcriptPage(
    f.workspace,
    child.group,
    child.thread,
  ).messages;
  assert.equal(user.firstSeq, reply.firstSeq);
  assert.notEqual(user.id, reply.id);
  assert.equal(
    (await at(child.group, child.thread, user.firstSeq + 1, user.id)).ok,
    false,
  );
  assert.equal(
    (await at(child.group, thread, user.firstSeq, user.id)).ok,
    false,
  );
  const nested = (await at(child.group, child.thread, user.firstSeq, user.id))
    .desk;
  assert(nested?.kind === "fork" && nested.truncated);
  assert.deepEqual(
    r.store
      .transcriptPage(f.workspace, nested.group, nested.thread)
      .messages.map((m) => m.text),
    ["first question"],
  );
  assert.equal(
    r.store.transcriptPage(f.workspace, group, thread).messages.at(-1)?.text,
    last.text,
  );
  assert.equal(f.agent.prompts.length, 1);
});
test("message bookmarks survive restart, verify ownership, do not overwrite newer changes and edit branches exclude the question", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const desk = (request: DeskRequest) =>
    r.send({ type: "desk.action", request });
  for (const text of ["alpha", "bravo"]) {
    const { turnId } = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId: group,
      messageId: text,
      text,
    });
    assert(turnId);
    const threadId = r.store.bindings.latest(group)!.nativeId;
    r.notify("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: "part",
      delta: text + " answer",
    });
    r.finish(threadId, turnId);
  }
  const messages = r.store.transcriptPage(f.workspace, group, thread).messages;
  const at = (index: number) => ({
    group,
    thread,
    message: messages[index].id,
    seq: messages[index].firstSeq,
  });
  const request = {
    kind: "bookmark",
    anchor: at(1),
    revision: 0,
    saved: true,
  } as const;
  assert(!isDeskRequest({ ...request, preview: "client text" }));
  for (const anchor of [
    { ...at(1), seq: at(0).seq },
    { ...at(1), thread: "other" },
    { ...at(1), group: "other" },
  ])
    assert(!(await desk({ ...request, anchor })).ok);
  assert((await desk(request)).ok);
  assert.equal((await desk(request)).error?.code, "desk_conflict");
  assert((await desk({ ...request, anchor: at(2), revision: 1 })).ok);
  r.close();
  r = f.launch();
  const list = (await desk({ kind: "bookmarks" })).desk;
  assert(list?.kind === "bookmarks");
  assert.equal(list.revision, 2);
  assert.deepEqual(
    list.items.map((x) => x.preview),
    ["bravo", "alpha answer"],
  );
  const other = realpathSync(mkdtempSync(join(tmpdir(), "corax-other-")));
  t.after(() => rmSync(other, { recursive: true, force: true }));
  const { manageBookmarks } = await import("../src/workbench/bookmarks.js");
  assert.deepEqual(manageBookmarks(r.store, other, { kind: "bookmarks" }), {
    kind: "bookmarks",
    items: [],
    revision: 0,
  });
  assert.throws(() => manageBookmarks(r.store, other, request), /desk_scope/);
  assert((await desk({ ...request, revision: 2, saved: false })).ok);
  assert.equal(
    (await desk({ ...request, revision: 2, anchor: at(2), saved: false })).error
      ?.code,
    "desk_conflict",
  );
  const removed = (await desk({ kind: "bookmarks" })).desk;
  assert(removed?.kind === "bookmarks");
  assert.deepEqual(
    removed.items.map((x) => x.anchor),
    [at(2)],
  );
  const edit = async (index: number) =>
    desk({ kind: "fork", mode: "edit", anchor: at(index) });
  assert(!(await edit(1)).ok);
  const fork = (await edit(2)).desk;
  assert(fork?.kind === "fork");
  assert.equal(fork.prompt, "bravo");
  assert.deepEqual(
    r.store
      .transcriptPage(f.workspace, fork.group, fork.thread)
      .messages.map((m) => m.text),
    ["alpha", "alpha answer"],
  );
  assert.deepEqual(
    r.store.transcriptPage(f.workspace, group, thread).messages,
    messages,
  );
  assert(!r.store.bindings.latest(fork.group));
  assert.equal(f.agent.prompts.length, 2);
});
test("workbench: workspace path and sensitive data checks", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  writeFileSync(join(f.workspace, "ok.md"), "example");
  writeFileSync(join(f.workspace, "bad.txt"), "token: test-only");
  fixtureLink("ok.md", join(f.workspace, "copy.md"));
  for (const path of ["ok.md", "../ok.md", "bad.txt", ".env", "copy.md"]) {
    const result = await r.send({
      type: "desk.action",
      request: { kind: "read", path },
    });
    assert.equal(result.ok, path === "ok.md", path);
  }
});
test("workbench: Git immutable approval, selective commit, stale conflict, worktree and fast-forward", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-git-")));
  const db = new SqliteStore(join(root, "history.sqlite"));
  t.after(() => db.close());
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git(root, "init", "-b", "main", "demo");
  const cwd = join(root, "demo");
  const run = (...args: string[]) => git(cwd, ...args);
  run("config", "core.autocrlf", "false");
  run("config", "user.name", "Corax tests");
  run("config", "user.email", "local@example.invalid");
  const write = (p: string, text: string) => writeFileSync(join(cwd, p), text);
  write("a.txt", "one\n");
  write("b.txt", "two\n");
  run("add", ".");
  run("commit", "-m", "base");
  const assets = createRunnerAssetRegistry(
    createDevInstance({
      projectRoot: root,
      workspace: cwd,
      coraxVersion: "0.9.0",
    }),
    "0.9.0",
  );
  t.after(() => {
    assert(assets.cleanup().removed);
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = new Repository(cwd, db.desk, assets);
  const source = { group: "conversation", thread: "thread" };
  const receipts = () => db.desk.deliveries(source.group, source.thread);
  assert(
    !isDeskRequest({ kind: "review", group: "conversation", layer: "staged" }),
  );
  assert(!isDeskRequest({ kind: "compare", base: "--all" }));
  assert.throws(() => repo.compare("../main"), /scope/);
  function prepare(action: GitAction, paths: string[], argument = "") {
    const proposal = repo.propose({
      source,
      action,
      paths,
      version: repo.review().version,
      argument,
    });
    assert(proposal.kind === "propose");
    return proposal.digest;
  }
  run("branch", "base");
  write("a.txt", "pre-existing\none\n");
  repo.capture("conversation");
  write("a.txt", "pre-existing\nchanged\n");
  repo.capture("conversation", "first");
  assert.deepEqual(db.desk.load("conversation").stats, [
    { turn: "first", added: 1, removed: 1, count: 1, partial: false },
  ]);
  const diff = new Repository(cwd, db.desk, assets).inspect(
    "conversation",
    "first",
  ).files[0];
  assert.match(diff.patch, /\+changed/);
  assert.doesNotMatch(diff.patch, /pre-existing/);
  assert.deepEqual([diff.added, diff.removed], [1, 1]);
  assert.throws(() => prepare("restore", ["a.txt"]), /protected/);
  repo.capture("conversation");
  write("a.txt", "one\n");
  repo.capture("conversation", "second");
  assert.match(repo.inspect("conversation").files[0].patch, /-pre-existing/);
  assert.match(
    repo.inspect("conversation", "second").files[0].patch,
    /-changed/,
  );
  write("a.txt", "new\n");
  write("b.txt", "staged\n");
  run("add", "b.txt");
  write("b.txt", "unstaged-only\n");
  const staged = repo.layer("staged");
  assert.deepEqual(
    staged.files.map((f) => f.path),
    ["b.txt"],
  );
  assert.match(staged.files[0].patch, /\+staged/);
  assert.doesNotMatch(staged.files[0].patch, /unstaged-only/);
  const unstaged = repo.layer("unstaged");
  assert.match(
    unstaged.files.find((f) => f.path === "b.txt")!.patch,
    /-staged\n\+unstaged-only/,
  );
  assert.equal(staged.version, unstaged.version);
  assert.throws(() => prepare("commit", ["b.txt"], "mixed"), /scope/);
  assert.throws(() => prepare("restore", ["b.txt"]), /scope/);
  write("b.txt", "staged\n");
  const outdated = prepare("stage", ["a.txt"]);
  write("a.txt", "modified\n");
  assert.throws(() => repo.confirm(outdated), /conflict/);
  const id = prepare("commit", ["a.txt"], "changed");
  repo.capture("conversation");
  repo.confirm(id);
  repo.capture("conversation", "cross-head");
  assert.throws(() => repo.inspect("conversation"), /unavailable/);
  assert.throws(
    () => repo.inspect("conversation", "cross-head"),
    /unavailable/,
  );
  assert.deepEqual(repo.inspect("conversation", "first").files[0], diff);
  assert.equal(receipts()[0].result, run("rev-parse", "HEAD"));
  assert.deepEqual(db.desk.deliveries(source.group, "other"), []);
  assert.deepEqual(db.desk.deliveries("other", source.thread), []);
  const compared = repo.compare("base");
  assert(isDeskResult(compared));
  assert.equal(compared.ahead, 1);
  assert.equal(compared.behind, 0);
  assert.deepEqual(
    compared.changes.files.map((f) => f.path),
    ["a.txt"],
  );
  assert.match(compared.changes.files[0].patch, /\+modified/);
  assert.throws(() => repo.confirm(id));
  assert.equal(run("show", "--format=", "--name-only", "HEAD"), "a.txt");
  assert.equal(run("diff", "--cached", "--name-only"), "b.txt");
  repo.confirm(prepare("unstage", ["b.txt"]));
  assert.throws(() => prepare("restore", ["b.txt"]), /protected/);
  write("b.txt", "two\n");
  const restoreGroup = "fresh";
  repo.capture(restoreGroup);
  write("b.txt", "observed\n");
  repo.capture(restoreGroup, "turn");
  const restore = () =>
    repo.propose({
      source: { group: restoreGroup, thread: "fresh-thread" },
      version: repo.review().version,
      paths: ["b.txt"],
      action: "restore",
      argument: "",
    });
  write("b.txt", "newer\n");
  assert.throws(restore, /protected/);
  assert.equal(readFileSync(join(cwd, "b.txt"), "utf8"), "newer\n");
  write("b.txt", "observed\n");
  const proposal = restore();
  assert(proposal.kind === "propose");
  repo.confirm(proposal.digest);
  assert.equal(run("status", "--porcelain"), "");
  const initial = repo.worktrees();
  assert(isDeskRequest({ kind: "trees" }));
  assert(!isDeskRequest({ kind: "trees", path: root }));
  assert(isDeskResult(initial));
  assert.equal(initial.root, cwd);
  assert.equal(initial.trees.length, 1);
  assert(!("files" in initial));
  assert(
    !isDeskResult({ ...initial, trees: [...initial.trees, ...initial.trees] }),
  );
  assert(!isDeskResult({ ...initial, root: root }));
  assert.throws(() => prepare("worktree", [], "main"), /conflict/);
  const staleTree = prepare("worktree", [], "parallel");
  write("a.txt", "uncommitted\n");
  assert.throws(() => repo.confirm(staleTree), /conflict/);
  assert(repo.worktrees().dirty);
  const approvedTree = prepare("worktree", [], "parallel");
  const created = repo.confirm(approvedTree);
  assert.throws(() => repo.confirm(approvedTree), /conflict/);
  assert(created.kind === "confirm");
  const child = created.result;
  const other = new Repository(child, db.desk, assets).worktrees();
  assert.equal(other.repository, initial.repository);
  assert.equal(other.root, child);
  assert.equal(other.trees.find((t) => t.path === child)?.branch, "parallel");
  assert.equal(readFileSync(join(child, "a.txt"), "utf8"), "modified\n");
  assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "uncommitted\n");
  write("a.txt", "modified\n");
  writeFileSync(join(child, "a.txt"), "independent\n");
  assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "modified\n");
  git(child, "commit", "-am", "branch");
  assert.equal(repo.compare("parallel").behind, 1);
  repo.confirm(prepare("merge", [], "parallel"));
  assert.equal(receipts()[0].result, git(child, "rev-parse", "HEAD"));
  git(child, "commit", "--allow-empty", "-m", "child advances");
  run("commit", "--allow-empty", "-m", "parent advances");
  assert.throws(() => prepare("merge", [], "parallel"), /diverged/);
  assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "independent\n");
  const slots = assets.instance.manifest.assets.filter((a) =>
    a.assetId.endsWith(":workbench:git"),
  );
  assert.equal(slots.length, 1);
  assert.equal(slots[0].status, "removed");
  git(cwd, "worktree", "add", "--detach", join(root, "detached"), "HEAD");
  assert.equal(
    repo.worktrees().trees.find((t) => t.path === join(root, "detached"))
      ?.branch,
    "",
  );
  rmSync(join(root, "detached"), { recursive: true });
  assert(
    !repo.worktrees().trees.some((t) => t.path === join(root, "detached")),
  );
  run("mv", "a.txt", "renamed.txt");
  writeFileSync(join(cwd, "sample.bin"), Buffer.from([0, 1, 2]));
  const changed = repo.review().files;
  assert.equal(changed.find((f) => f.path === "renamed.txt")?.prior, "a.txt");
  assert(changed.find((f) => f.path === "sample.bin")?.binary);
  run("remote", "add", "origin", "https://example.invalid/corax/test.git");
  // Only the test transport changes: push and inspect refs in a local bare
  // repository. gh is a recording stub, never a real publishing command.
  const bare = join(root, "test.git");
  git(root, "init", "--bare", bare);
  git(cwd, "push", bare, "HEAD~1:refs/heads/stable");
  const invoke = Git.prototype.run;
  const prs: string[][] = [];
  t.mock.method(
    Git.prototype,
    "run",
    function (
      this: Git,
      args: string[],
      tool?: "git" | "gh",
      network?: boolean,
    ) {
      if (tool === "gh") {
        prs.push(args);
        if (prs.length > 1) throw Error("lost receipt");
        return "https://example.invalid/corax/test/pull/7";
      }
      if (network) {
        assert(["push", "ls-remote"].includes(args[0]));
        assert(args.includes("origin"));
        return invoke.call(
          this,
          args.map((a) => (a === "origin" ? bare : a)),
        );
      }
      return invoke.call(this, args, tool, network);
    },
  );
  assert.throws(() => prepare("pr", [], "stable"), /conflict/);
  repo.confirm(prepare("push", []));
  assert.equal(
    git(bare, "rev-parse", "refs/heads/main"),
    run("rev-parse", "HEAD"),
  );
  const createdPr = repo.confirm(prepare("pr", [], "stable"));
  assert(isDeskResult({ kind: "deliveries", items: receipts() }));
  assert.equal(
    receipts()[0].result,
    "https://example.invalid/corax/test/pull/7",
  );
  assert.equal(receipts()[0].target, "stable");
  assert(!JSON.stringify(receipts()).includes("backup"));
  assert.deepEqual(createdPr, {
    kind: "confirm",
    result: "https://example.invalid/corax/test/pull/7",
  });
  assert.deepEqual(prs, [
    [
      "pr",
      "create",
      "--repo",
      "https://example.invalid/corax/test",
      "--head",
      "main",
      "--base",
      "stable",
      "--fill",
    ],
  ]);
  const missingReceipt = prepare("pr", [], "stable");
  assert.throws(() => repo.confirm(missingReceipt), /unknown/);
  assert.equal(receipts()[0].state, "unknown");
  assert.equal(receipts()[0].result, "");
  assert.throws(() => repo.confirm(missingReceipt), /conflict/);
  assert.equal(prs.length, 2);
  const push = prepare("push", []);
  const pr = prepare("pr", [], "stable");
  assert.throws(() => repo.confirm(push), /conflict/);
  run(
    "remote",
    "set-url",
    "--add",
    "--push",
    "origin",
    "https://example.invalid/corax/other.git",
  );
  assert.throws(() => repo.confirm(pr), /scope|conflict/);
  assert.throws(() => prepare("pr", [], "stable"), /scope/);
  run(
    "remote",
    "set-url",
    "--add",
    "--push",
    "origin",
    "https://example.invalid/corax/third.git",
  );
  assert.throws(() => prepare("push", []), /scope/);
  run("commit", "-m", "rename");
  write(".hidden", "original\n");
  run("add", ".hidden");
  run("commit", "-m", "shared");
  run("switch", "-c", "other");
  write(".hidden", "other\n");
  run("commit", "-am", "other");
  run("switch", "main");
  write(".hidden", "main\n");
  run("commit", "-am", "main");
  assert.throws(() => run("merge", "other"));
  assert(!repo.review().files.some((f) => f.path === ".hidden"));
  assert.throws(() => prepare("stage", ["sample.bin"]), /unmerged/);
  assert(run("ls-files", "--unmerged").includes(".hidden"));
});

test("workbench: image capability, two file snapshots, bound steer and lost receipt, regenerate without replay", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const model = { id: "vision", name: "Vision", efforts: [], isDefault: true };
  f.agent.models = [model];
  const calls: string[][] = [];
  f.agent.steerMain = async (...args) => {
    calls.push(args);
    if (args[2] === "lost") throw Error("disconnect");
    return "accepted";
  };
  const r = f.launch();
  t.after(r.close);
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const image = {
    version: 1,
    kind: "image",
    label: "test.png",
    text: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==",
  } as const;
  const materials = [
    image,
    ...["first", "second"].map(
      (text) =>
        ({ version: 1, kind: "file", label: text + ".txt", text }) as const,
    ),
  ];
  const send = {
    type: "turn.send",
    sessionId: group,
    historySource: "corax",
    text: "inspect",
    messageId: "image-turn",
    materials,
  } as const;
  await r.send({ type: "models.list" });
  assert.equal(
    (await r.send({ ...send, messageId: "unsupported" })).error?.code,
    "image_unavailable",
  );
  Object.assign(model, { images: true });
  f.agent.identity.version = "unknown";
  assert.equal(
    (await r.send({ ...send, messageId: "wrong-version" })).error?.code,
    "image_unavailable",
  );
  f.agent.identity.version = "0.177.4";
  const response = await r.send(send);
  const turn = response.turnId;
  assert(turn, JSON.stringify(response.error));
  assert.deepEqual(f.agent.images, [image.text]);
  assert.match(f.agent.prompts[0], /first.*second/);
  assert(!f.agent.prompts[0].includes("base64"));
  const native = r.store.bindings.latest(group)!.nativeId;
  const steer = {
    kind: "steer",
    id: "one",
    group,
    thread,
    turn,
    instance: f.agent.providerInstanceId,
    text: "note",
  } as const;
  const desk = (request: DeskRequest) =>
    r.send({ type: "desk.action", request });
  assert(!(await desk({ ...steer, turn: "other" })).ok);
  assert(!(await desk({ ...steer, instance: "other" })).ok);
  assert.deepEqual((await desk(steer)).desk, {
    kind: "steer",
    status: "accepted",
  });
  const lost = { ...steer, id: "two", text: "lost" };
  assert.deepEqual((await desk(lost)).desk, {
    kind: "steer",
    status: "unknown",
  });
  assert(!(await desk(lost)).ok);
  assert.deepEqual(calls, [
    [native, turn, "note"],
    [native, turn, "lost"],
  ]);
  r.notify("item/agentMessage/delta", {
    threadId: native,
    turnId: turn,
    itemId: "answer",
    delta: "reply",
  });
  r.finish(native, turn);
  assert(!(await desk({ ...steer, id: "three" })).ok);
  const reply = r.store
    .transcriptPage(f.workspace, group, thread)
    .messages.at(-1)!;
  const fork = await desk({
    kind: "fork",
    mode: "answer",
    anchor: { group, thread, message: reply.id, seq: reply.firstSeq },
  });
  assert(fork.desk?.kind === "fork", JSON.stringify(fork.error));
  assert.deepEqual(fork.desk.materials, materials);
  assert.equal(fork.desk.prompt, send.text);
  assert.equal(f.agent.turnStarts, 1);
  const items = [
    { id: "image-turn", target: "vision", text: "inspect", materials },
  ];
  assert((await desk({ kind: "save", group, thread, items, revision: 0 })).ok);
  const restored = await desk({ kind: "load", group, thread });
  assert(restored.desk?.kind === "load");
  assert.deepEqual(restored.desk.items, []);
});

test("review: first turn, scoped Git confirmation and delivery survive a Runner restart", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: f.workspace, encoding: "utf8" }).trim();
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  writeFileSync(join(f.workspace, ".gitignore"), "history.sqlite*\n");
  const file = join(f.workspace, "example.ts");
  writeFileSync(file, "before\n");
  git("add", "example.ts", ".gitignore");
  git("commit", "-m", "base");
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const request = (request: DeskRequest) =>
    r.send({ type: "desk.action", request });
  const { turnId: turn } = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: group,
    messageId: "change",
    text: "change",
  });
  assert(turn);
  writeFileSync(file, "after\n");
  const threadId = r.store.bindings.latest(group)!.nativeId;
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId: turn,
    itemId: "result",
    delta: "done",
  });
  r.finish(threadId, turn);
  const data = (await request({ kind: "load", group, thread })).desk;
  assert(data?.kind === "load");
  assert.deepEqual(data.stats, [
    { turn, count: 1, partial: false, added: 1, removed: 1 },
  ]);
  const review = (await request({ kind: "review" })).desk;
  assert(review?.kind === "review");
  const revision = {
    source: { group, thread },
    action: "commit" as const,
    paths: ["example.ts"],
    argument: "test change",
    version: review.changes.version,
  };
  assert.equal(
    (
      await request({
        kind: "propose",
        revision: { ...revision, source: { group, thread: "wrong" } },
      })
    ).error?.code,
    "desk_scope",
  );
  const proposal = (await request({ kind: "propose", revision })).desk;
  assert(proposal?.kind === "propose");
  assert((await request({ kind: "confirm", digest: proposal.digest })).ok);
  const head = git("rev-parse", "HEAD");
  r.close();
  r = f.launch();
  const result = (await request({ kind: "deliveries", group, thread })).desk;
  assert(result?.kind === "deliveries");
  assert.equal(result.items[0].result, head);
  assert.equal(
    (await request({ kind: "deliveries", group, thread: "other" })).error?.code,
    "desk_scope",
  );
  const snapshot = (await request({ kind: "review", group, turn })).desk;
  assert(snapshot?.kind === "review");
  assert.match(snapshot.changes.files[0].patch, /\+after/);
});
