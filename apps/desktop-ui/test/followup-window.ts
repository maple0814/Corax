import {
  isPlanView,
  isRunFact,
  isWorkflowGraph,
  type CoraxCommand,
  type CoraxEvent,
} from "@corax/protocol";

type Wait = (key: string, condition: () => unknown) => Promise<void>;
const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const all = (selector: string) => [
  ...document.querySelectorAll<HTMLElement>(selector),
];
const draft = () =>
  document.querySelector<HTMLTextAreaElement>(
    ".composer-surface textarea:enabled",
  )?.value;
const submit = () => one(".composer-surface .send-button[type=submit]:enabled");
const answer = "已核对本次记录，未运行测试。";
const question = "/corax orchestrate CORAX_FOLLOWUP";
const sheet = () =>
  all(".plan-sheet").find(
    (s) => s.querySelector("h3")?.textContent === "核对本次运行",
  );
const action = (title: string) =>
  [
    ...(sheet()?.querySelectorAll<HTMLButtonElement>("footer button:enabled") ??
      []),
  ].find((b) => b.textContent === title);
const drawer = ".activity-drawer.is-open";

async function preview(wait: Wait, revisionId: string) {
  if (one(drawer)) {
    one(`${drawer} .activity-drawer-close`)!.click();
    await wait("followup_closed", () => !one(drawer));
  }
  one(".panel-toggle")!.click();
  const option = () => one('.surface-options button[data-panel="workflow"]');
  await wait("followup_option", option);
  option()!.click();
  const details = `${drawer} .workflow-followup`;
  await wait(
    "followup_workflow",
    () =>
      document.querySelector<HTMLButtonElement>(
        `${drawer} .agent-monitor .ui-select`,
      )?.value === revisionId && one(`${details} summary`),
  );
  one(`${details} summary`)!.click();
  const text = () => one(`${details}[open] pre`)?.textContent;
  await wait("followup_preview", text);
  return text()!;
}

export async function verifyFollowupWindow({
  wait,
  edit,
  requests,
  events,
  manual,
}: {
  wait: Wait;
  edit: (text: string) => Promise<void>;
  requests: CoraxCommand[];
  events: CoraxEvent[];
  manual: () => Promise<void>;
}) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("followup_scope");
  const sends = () => requests.filter((c) => c.type === "turn.send");
  const session = sends()[0].sessionId;
  const of = (type: CoraxEvent["type"]) =>
    events.filter((e) => e.type === type && e.sessionId === session);
  const starts = () => requests.filter((c) => c.type === "run.start");
  const switchTo = async (title: string) => {
    const other = () => one(".thread-item:enabled");
    await wait(
      "followup_other",
      () => other()?.querySelector("strong")?.textContent === title,
    );
    other()!.click();
    await wait(
      "followup_title",
      () =>
        one(".workspace-breadcrumb strong")?.title === title &&
        draft() !== undefined,
    );
  };
  const first = "外部已改名 · 对话 1";
  await switchTo(first);
  if (draft() !== "未发：核对第一组") throw new Error("followup_first_note");
  await manual();
  await edit(question);
  await wait("followup_submit", submit);
  submit()!.click();
  await wait(
    "followup_proposed",
    () => action("批准计划") && of("plan.revised").length === 2,
  );
  const proposal = of("plan.revised")[1].payload;
  if (!isPlanView(proposal)) throw new Error("followup_plan");
  const r = proposal.revision,
    step = r.draft.steps[0];
  if (
    r.sessionId !== session ||
    r.policy?.participation !== "adaptive" ||
    r.policy.report !== "manual" ||
    r.policy.reporter ||
    r.author !== "fixture-main" ||
    r.executors?.length !== 1 ||
    r.executors[0].id !== "main" ||
    r.executors[0].model !== r.author ||
    r.draft.steps.length !== 1 ||
    step.executorProfileId !== "main" ||
    step.allowedCapabilities.join() !== "read" ||
    step.workspaceScope.length ||
    step.expectedArtifacts.length ||
    of("run.fact").length ||
    starts().length
  )
    throw new Error("followup_wrong_plan");
  action("批准计划")!.click();
  await wait(
    "followup_approved",
    () => action("开始执行") && of("plan.reviewed").length === 2,
  );
  const review = of("plan.reviewed")[1].payload;
  if (
    !isPlanView(review) ||
    review.review?.actor !== "local_user" ||
    review.review.decision !== "approved" ||
    review.review.hash !== r.hash ||
    review.review.revisionId !== r.revisionId ||
    of("run.fact").length ||
    starts().length
  )
    throw new Error("followup_wrong_review");
  action("开始执行")!.click();
  await wait("followup_graph", () => of("workflow.graph").length === 1);
  const graph = of("workflow.graph")[0].payload;
  const facts = of("run.fact")
    .map((e) => e.payload)
    .filter(isRunFact);
  if (
    !isWorkflowGraph(graph) ||
    graph.status !== "completed" ||
    graph.revisionId !== r.revisionId ||
    graph.hash !== r.hash ||
    graph.artifacts.length ||
    facts.map((f) => f.state).join() !==
      "started,dispatch,bound,succeeded,completed" ||
    facts.some(
      (f, i) =>
        f.index !== i + 1 ||
        f.runId !== graph.runId ||
        f.hash !== r.hash ||
        f.revisionId !== r.revisionId,
    ) ||
    facts[2].nativeThread !== "local-return" ||
    facts[2].nativeTurn !== "record-work"
  )
    throw new Error("followup_wrong_facts");
  const before = requests.length;
  const text = await preview(wait, r.revisionId);
  if (
    text.split("\n").length !== 4 ||
    !text.includes(
      `运行 ${graph.runId} · 修订 ${r.hash.slice(0, 12)} · 执行完成 #5`,
    ) ||
    !text.endsWith("步骤 1 · 步骤成功 #4")
  )
    throw new Error("followup_records");
  const fill = () => one(`${drawer} .workflow-followup[open] button:enabled`);
  await wait("followup_fill", fill);
  fill()!.click();
  await wait(
    "followup_draft",
    () => draft() === text && !one(drawer) && submit(),
  );
  if (
    requests.length !== before ||
    sends().length !== 9 ||
    sends()[8].text !== question ||
    one(".composer-routing")
  )
    throw new Error("followup_early_send");
  const offset = events.length;
  submit()!.click();
  const rows = () => all("[data-message-id]");
  const matching = (role: string, value: string) =>
    rows().filter(
      (row) =>
        row.classList.contains(`message-${role}`) &&
        row.querySelector(".message-body")?.textContent === value,
    );
  await wait(
    "followup_answer",
    () =>
      matching("assistant", answer).length === 1 &&
      of("turn.completed").at(-1)?.turnId === "record-answer",
  );
  const sent = sends()[9];
  const live = events.slice(offset);
  const start = live.filter((e) => e.type === "turn.started");
  if (
    !sent?.messageId ||
    sent.sessionId !== session ||
    sent.text !== text ||
    sent.historySource !== "corax" ||
    sent.selection?.id !== r.author ||
    sent.selection.effort !== "medium" ||
    sent.executor ||
    sent.handoff ||
    (sent.main && sent.main !== "codex") ||
    start.length !== 1 ||
    start[0].payload.messageId !== sent.messageId ||
    start[0].payload.nativeThread !== "local-return" ||
    start[0].payload.main !== "codex" ||
    start[0].payload.model !== r.author ||
    start[0].turnId !== "record-answer" ||
    live.some(
      (e) =>
        e.sessionId !== session ||
        /^(run|workflow|plan|approval)\./.test(e.type),
    )
  )
    throw new Error("followup_wrong_send");
  const ids = () =>
    rows()
      .map((el) => el.dataset.messageId)
      .join();
  const original = ids();
  const valid = () =>
    matching("user", text).length === 1 &&
    matching("user", text)[0].dataset.messageId === sent.messageId &&
    matching("assistant", answer).length === 1 &&
    // Plan cards also have scroll anchors. The local receipt must remain
    // inspectable there, never as part of a conversation message or draft.
    [...(sheet()?.querySelectorAll("details p") ?? [])].some(
      (line) =>
        line.querySelector("code")?.textContent?.startsWith("4 inspect ") &&
        line.textContent?.includes("PRIVATE_EXECUTION_SAMPLE"),
    ) &&
    !rows().some(
      (row) =>
        row !== sheet() &&
        row.textContent?.includes("PRIVATE_EXECUTION_SAMPLE"),
    ) &&
    !text.includes("PRIVATE_EXECUTION_SAMPLE") &&
    !draft()?.includes("PRIVATE_EXECUTION_SAMPLE");
  if (matching("user", text).length !== 1)
    throw new Error("followup_question_count");
  if (matching("user", text)[0].dataset.messageId !== sent.messageId)
    throw new Error("followup_question_id");
  if (!valid()) throw new Error("followup_private_execution");
  const last = requests.length;
  await switchTo("第二组模型核对 · 对话 2");
  if (
    draft() !== "未发：核对第二组" ||
    matching("user", text).length ||
    matching("assistant", answer).length ||
    sheet()
  )
    throw new Error("followup_leak");
  await switchTo(first);
  await wait("followup_restored", valid);
  if (
    draft() !== "" ||
    ids() !== original ||
    !requests
      .slice(last)
      .some((c) => c.type === "session.replay" && c.sessionId === session) ||
    (await preview(wait, r.revisionId)) !== text ||
    all(".thread-item").length !== 2 ||
    sends().length !== 10 ||
    starts().length !== 1 ||
    of("run.fact").length !== 5 ||
    of("plan.revised").length !== 2 ||
    of("plan.reviewed").length !== 2 ||
    requests.some((c) => c.type === "session.create")
  )
    throw new Error("followup_replay");
  one(`${drawer} .activity-drawer-close`)!.click();
  await wait("followup_done", () => !one(drawer));
}
