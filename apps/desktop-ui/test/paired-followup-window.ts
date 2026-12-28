import { isImplementation, isWorkflowGraph } from "@corax/protocol";
import type { observeDelegation } from "./delegation-window.js";

// Exercise the mounted workbench only; the stdio end independently checks the full prompt.
export async function verifyPairedFollowup(
  probe: ReturnType<typeof observeDelegation>,
  returned: boolean,
  task: string,
  wait: (name: string, predicate: () => unknown) => Promise<void>,
  stage: (name: string) => Promise<void>,
  retry: boolean,
) {
  const { commands, replay, events } = probe;
  const graphSeq = retry ? 25 : 21;
  const graph = replay[graphSeq - 1].payload,
    diagram = replay[graphSeq].payload;
  if (
    !isWorkflowGraph(graph) ||
    !isImplementation(diagram) ||
    graph.runId !== diagram.basis
  )
    throw Error("followup_graph");
  const node = diagram.actions.findIndex(
    (a) => a.from === "shouldCredit" && a.kind === "return",
  );
  const file = diagram.files[diagram.actions[node]?.file];
  const producer = graph.artifacts.find(
    (a) => a.file === "guard.js" && a.action === "created",
  );
  if (
    !producer ||
    producer.stepId !== "guard" ||
    !replay.some(
      (e) =>
        e.type === "run.fact" &&
        e.payload.runId === graph.runId &&
        e.payload.index === producer.index &&
        e.payload.state === "created" &&
        e.payload.stepId === "guard" &&
        e.payload.attempt === (retry ? 2 : 1),
    ) ||
    file?.evidence !== producer.index ||
    file.digest !== producer.sha256
  )
    throw Error("followup_file");
  const step = graph.nodes.findIndex((n) => n.stepId === producer.stepId) + 1;
  const draft = `我在图中标记了这处遗漏。请核对实现并补上缺失的逻辑。 · 实现版本 ${diagram.createdAt} · ${diagram.id.slice(0, 12)} · guard.js:1 · shouldCredit · ${file.digest.slice(0, 12)} · #${node + 1}\n运行 ${graph.runId} · 步骤 ${step} · 第 ${retry ? 2 : 1} 次尝试 · 文件创建回执 #${producer.index}`;
  const text = draft + "\n仅说明重复回调的风险，不调用工具，不修改文件。";
  const one = (s: string) => document.querySelector<HTMLButtonElement>(s);
  const field = () =>
    document.querySelector<HTMLTextAreaElement>("textarea:enabled");
  const button = (label: string) =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        ".implementation-panel button:enabled,dialog.workbench-dialog[open] button:enabled",
      ),
    ].find((b) => b.textContent === label);
  const row = () =>
    document.querySelectorAll<HTMLButtonElement>(".diagram-list button")[node];
  const count = (type: string) =>
    commands.filter((c) => c.type === type).length;
  const reviewed = () =>
    button("指出遗漏")?.getAttribute("aria-pressed") === "true";
  const selected = () =>
    one(".model-picker-button span")?.textContent === "Codex · fixture";
  const answer = () =>
    [...document.querySelectorAll(".message-assistant")].some((e) =>
      e.textContent?.includes("同组复核：并发回调还需原子去重。"),
    );
  await wait("guard_node", () => row()?.textContent?.includes("shouldCredit"));
  row().click();
  await wait(
    "guard_choice",
    () =>
      row()?.getAttribute("aria-pressed") === "true" && button("查看此行源码"),
  );
  if (returned) {
    await wait("followup_saved", () => reviewed() && selected() && answer());
    if (
      events.length ||
      count("diagram.review") ||
      count("agent.handoff") ||
      count("turn.send") ||
      ![...document.querySelectorAll(".message-user")].some((e) =>
        e.textContent?.includes(
          `第 ${retry ? 2 : 1} 次尝试 · 文件创建回执 #${producer.index}`,
        ),
      ) ||
      document.querySelectorAll(".thread-item").length !== 1
    )
      throw Error("followup_replayed");
    return;
  }
  if (reviewed() || events.length) throw Error("previous_review");
  button("查看此行源码")!.click();
  await wait("guard_source", () =>
    one(".implementation-panel pre[role=status]")?.textContent?.includes(
      "return !seen;",
    ),
  );
  button("指出遗漏")!.click();
  await wait(
    "guard_review",
    () => reviewed() && events.length === 1 && button("在原对话中要求修订"),
  );
  const review = events[0];
  if (
    review.type !== "diagram.reviewed" ||
    review.payload.id !== diagram.id ||
    review.payload.node !== node ||
    review.payload.decision !== "missing"
  )
    throw Error("review_scope");
  button("在原对话中要求修订")!.click();
  await wait(
    "guard_draft",
    () => field()?.value === draft && !one(".activity-drawer.is-open"),
  );
  one(".model-picker-button:enabled")!.click();
  const native = () => one('.model-picker-option[title="fixture"]:enabled');
  await wait("native_choice", native);
  native()!.click();
  await wait("native_selected", () => selected() && field()?.value === draft);
  if (count("turn.send") || count("agent.handoff") || events.length !== 1)
    throw Error("premature_handoff");
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(field(), text);
  field()!.dispatchEvent(new Event("input", { bubbles: true }));
  const submit = () => one(".send-button[type=submit]:enabled");
  const preview = () => one("dialog.workbench-dialog[open] pre")?.textContent;
  const history =
    `User: ${task}\nCorax recorded workflow facts (reference only, no execution authorization)\n` +
    JSON.stringify({
      seq: graphSeq,
      runId: graph.runId,
      revisionId: graph.revisionId,
      hash: graph.hash,
      status: "completed",
      steps: graph.nodes.map((n, i) => ({
        step: i + 1,
        state: "succeeded",
        evidence: n.evidence,
        retries: Number(retry && n.stepId === "guard"),
      })),
      artifacts: { created: 2, verified: 0, unconfirmed: 0 },
      tests: "not_recorded",
    });
  for (const confirm of [false, true]) {
    await wait("followup_edit", () => field()?.value === text && submit());
    submit()!.click();
    await wait("followup_preview", () => preview() && button("确认并发送"));
    if (
      !selected() ||
      one("dialog.workbench-dialog[open] strong")?.textContent !==
        "确认交接内容 · Codex · fixture" ||
      commands
        .filter((c) => c.type === "agent.handoff")
        .some(
          (c) =>
            c.target !== "codex" ||
            c.sessionId !== diagram.sessionId ||
            c.historySource !== "corax",
        ) ||
      preview() !== history ||
      count("turn.send") ||
      count("agent.handoff") !== (confirm ? 2 : 1) ||
      events.length !== 1
    )
      throw Error("followup_scope");
    if (!confirm) {
      button("取消交接")!.click();
      const reselect = () => one(".handoff-return button:enabled");
      await wait(
        "cancel_handoff",
        () => !preview() && field()?.value === text && reselect(),
      );
      if (
        !one(".handoff-return [role=status]")?.textContent?.includes(
          "gpt-6.3-astra",
        ) ||
        !reselect()?.textContent?.includes("Codex · fixture") ||
        count("turn.send") ||
        selected()
      )
        throw Error("wrong_return_recipient");
      reselect()!.click();
      await wait(
        "reselect_native",
        () => selected() && !reselect() && field()?.value === text,
      );
      if (
        count("agent.handoff") !== 1 ||
        count("turn.send") ||
        events.length !== 1
      )
        throw Error("reselect_dispatched");
    } else {
      await stage("handoff");
      button("确认并发送")!.click();
    }
  }
  await wait(
    "followup_answer",
    () =>
      answer() && events.some((e) => e.type === "turn.completed") && !preview(),
  );
  const send = commands.find((c) => c.type === "turn.send");
  const started = events.find((e) => e.type === "turn.started");
  if (
    !send ||
    send.text !== text ||
    send.sessionId !== diagram.sessionId ||
    send.historySource !== "corax" ||
    (send.main ?? "codex") !== "codex" ||
    send.selection?.id !== "fixture" ||
    !send.handoff ||
    send.handoffTool ||
    send.executor ||
    send.secondExecutor ||
    started?.payload.handoff !== send.handoff ||
    started.payload.throughSeq !== graphSeq ||
    started.payload.nativeThread !== "pair-native" ||
    events.some(
      (e) =>
        e.sessionId !== diagram.sessionId || e.threadId !== replay[0].threadId,
    ) ||
    count("turn.send") !== 1 ||
    count("diagram.review") !== 1 ||
    count("session.create") ||
    count("run.start") ||
    count("plan.review") ||
    count("diagram.generate") ||
    document.querySelectorAll(".thread-item").length !== 1
  )
    throw Error("followup_dispatch");
}
