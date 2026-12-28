// Debug WebView only. The API fixture owns responses; the UI owns every command.
(async () => {
  const one = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const send = WebSocket.prototype.send;
  const { watchIntervention } =
    await import("/test/intervention-replay-window.ts");
  const probe = watchIntervention();
  const { sockets, events, missed } = probe;
  const requests = [];
  const rows = (type) =>
    events.filter((e) => e.type === type).map((e) => e.payload);
  const facts = () => rows("run.fact");
  const cmds = (type) => requests.filter((c) => c.type === type);
  const button = (root, text) =>
    all(root + " button").find((b) => b.textContent === text && !b.disabled);
  const planButton = (text) => button(".plan-sheet footer", text);
  const check = (value, reason) => {
    if (!value) throw Error(reason);
  };
  let phase = "startup";
  async function wait(name, predicate) {
    phase = name;
    const start = performance.now();
    while (!predicate()) {
      check(performance.now() - start < 18000, `timeout_${name}`);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === `#ack-${name}`);
  }
  try {
    location.hash = "ack-loading";
    await wait(
      "connection",
      () => one(".connection-state.is-ready") && one("textarea:enabled"),
    );
    WebSocket.prototype.send = function (raw) {
      if (this.url === "ws://127.0.0.1:4310/ws" && typeof raw === "string")
        requests.push(probe.observe(this, raw));
      return send.call(this, raw);
    };
    await stage("ready");
    await wait(
      "model",
      () => !one(".startup-splash") && one(".model-picker-button:enabled"),
    );
    one(".model-picker-button").click();
    const mainOption = () =>
      one(
        '.model-picker-option[title^="remote:"][title$=":gpt-6.3-astra"]:enabled',
      );
    await wait("main_menu", mainOption);
    const main = mainOption().title;
    mainOption().click();
    await wait("main_selected", () =>
      one(".model-picker-button span")?.textContent.includes("gpt-6.3-astra"),
    );
    const draft = {
      summary: "Two independent read-only markers",
      risks: [],
      steps: ["guard", "notify"].map((stepId, i) => ({
        stepId,
        title: stepId,
        description: `Return exactly ${i ? "BETA" : "ALPHA"} as the summary. No tools or files.`,
        executorProfileId: i ? "custom2" : "custom",
        dependsOn: [],
        allowedCapabilities: ["read"],
        workspaceScope: [],
        expectedArtifacts: [],
        acceptanceCriteria: [`Summary equals ${i ? "BETA" : "ALPHA"}`],
        timeout: 120,
        retryPolicy: { maxRetries: i ? 0 : 1 },
      })),
    };
    const task = `/corax orchestrate Return this exact proposed JSON object unchanged. Keep every field and string exactly as given, including the empty risks array. No tools, files or implementation during planning. ${JSON.stringify(draft)}`;
    const field = one("textarea:enabled");
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(field, task);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    const box = () => one(".composer-routing .ui-check");
    const picker = () =>
      one('.composer-routing .ui-select[aria-label="第二个执行模型"]');
    const form = () => new FormData(field.closest("form"));
    await wait("first_candidate", box);
    const executor = main.slice(0, 44) + "worker";
    const chooseSecond = async () => {
      box().click();
      await wait(
        "second_picker",
        () => picker() && form().get("executor") === executor,
      );
      picker().click();
      const options = () => [
        ...(document
          .getElementById(picker().getAttribute("aria-controls"))
          ?.querySelectorAll('[role=option][data-value$=":worker"]') ?? []),
      ];
      await wait("second_menu", () => options().length === 1);
      const item = options()[0];
      check(
        item.textContent.includes("api2") && item.dataset.value !== executor,
        "second_connection",
      );
      item.click();
      await wait(
        "second_selected",
        () => form().get("secondExecutor") === item.dataset.value,
      );
      return item.dataset.value;
    };
    const secondExecutor = await chooseSecond();
    await wait("submit", () => one(".send-button[type=submit]:enabled"));
    one(".send-button[type=submit]:enabled").click();
    await wait(
      "proposal",
      () => planButton("批准计划") && rows("plan.revised").length === 1,
    );
    const revision = rows("plan.revised")[0].revision;
    check(
      revision.author === "api1 · gpt-6.3-astra" &&
        JSON.stringify(revision.draft) === JSON.stringify(draft),
      "plan_scope",
    );
    check(
      cmds("turn.send").length === 1 &&
        cmds("turn.send")[0].main === main &&
        cmds("turn.send")[0].executor === executor &&
        cmds("turn.send")[0].secondExecutor === secondExecutor &&
        !facts().length,
      "plan_command",
    );
    planButton("批准计划").click();
    await wait(
      "approved",
      () => planButton("开始执行") && rows("plan.reviewed").length === 1,
    );
    check(
      rows("plan.reviewed")[0].review.decision === "approved" &&
        !facts().length,
      "review_scope",
    );
    await stage("approval");
    planButton("开始执行").click();
    await wait(
      "bound",
      () => facts().filter((f) => f.state === "bound").length === 2,
    );
    if (!one(".activity-drawer.is-open")) one(".panel-toggle").click();
    const panel = (name) =>
      one(`.surface-options button[data-panel="${name}"]`);
    await wait("agents", () => panel("agents"));
    panel("agents").click();
    const entry = (step, attempt) =>
      all(".instance-entry").find((b) =>
        b.textContent.includes(` · ${step} · 第 ${attempt} 次尝试 · `),
      );
    await wait("instances", () => entry("guard", 1) && entry("notify", 1));
    const guard1 = facts().find(
      (f) => f.stepId === "guard" && f.attempt === 1 && f.state === "bound",
    );
    const notify1 = facts().find(
      (f) => f.stepId === "notify" && f.attempt === 1 && f.state === "bound",
    );
    check(
      guard1?.callId && notify1?.callId && guard1.callId !== notify1.callId,
      "call_identity",
    );
    const detail = () => one(".instance-detail > small")?.textContent?.trim();
    const retry = () =>
      button(".instance-detail .attempt-actions", "停止后重试");
    const rail = (step) =>
      all(".sidebar-agent-row:enabled").find((b) =>
        b.querySelector("strong")?.textContent.includes(` · ${step} · `),
      );
    await wait("rail", () => rail("guard") && rail("notify"));
    for (const target of [notify1, guard1]) {
      rail(target.stepId).click();
      await wait(
        "rail_target",
        () =>
          detail() === target.callId &&
          document.activeElement === one(".instance-detail") &&
          entry(target.stepId, 1)?.getAttribute("aria-pressed") === "true",
      );
    }
    await wait("selected", () => detail() === guard1.callId && retry());
    check(facts().length === 5 && !entry("guard", 2), "before_retry");
    await stage("first");
    const first = [...sockets][0];
    first.close(1000, "fixture");
    await wait(
      "offline",
      () =>
        one(".header-reconnect") &&
        first.readyState === WebSocket.CLOSED &&
        !retry(),
    );
    check(
      all('.sidebar-agent-status[data-state="unknown"]').length === 2 &&
        all(".sidebar-agent-row").every((row) =>
          row.textContent.includes("结果未知"),
        ),
      "rail_offline",
    );
    one(".header-reconnect").click();
    await wait(
      "reconnected",
      () => sockets.size === 2 && probe.received() && retry(),
    );
    probe.verify(1, revision.sessionId);
    check(!cmds("attempt.retry").length, "automatic_retry");
    await stage("restart");
    retry().click();
    await wait(
      "replacement",
      () =>
        facts().some(
          (f) => f.stepId === "guard" && f.attempt === 2 && f.state === "bound",
        ) && missed.at(-1)?.type === "workflow.graph",
    );
    check(
      missed[0]?.type === "run.fact" &&
        missed.filter((e) => e.type === "run.fact").length >= 7 &&
        missed.some((e) => e.type === "workflow.graph") &&
        !missed.some((e) => e.type === "workflow.assessed"),
      "missing_gap",
    );
    const second = [...sockets][1];
    second.close(1000, "fixture");
    await wait(
      "gap_offline",
      () =>
        one(".header-reconnect") &&
        second.readyState === WebSocket.CLOSED &&
        !retry(),
    );
    one(".header-reconnect").click();
    await wait("gap_restore", () => sockets.size === 3 && probe.received());
    probe.verify(2, revision.sessionId);
    await wait(
      "workflow",
      () =>
        rows("workflow.graph").length === 1 &&
        entry("guard", 2) &&
        entry("notify", 1),
    );
    const guard2 = facts().find(
      (f) => f.stepId === "guard" && f.attempt === 2 && f.state === "bound",
    );
    check(
      guard2?.callId &&
        guard2.callId !== guard1.callId &&
        guard2.callId !== notify1.callId,
      "retry_identity",
    );
    check(
      rows("workflow.graph")[0].status === "completed" &&
        !rows("workflow.assessed").length &&
        !retry() &&
        !cmds("attempt.stop").length &&
        !cmds("run.cancel").length &&
        !one(".sidebar-agent-row") &&
        detail() === guard1.callId,
      "result_scope",
    );
    await stage("second");
    entry("guard", 2).click();
    await wait("new_identity", () => detail() === guard2.callId);
    panel("workflow").click();
    await wait(
      "graph",
      () => all(".workflow-node").length === 2 && one(".workflow"),
    );
    check(
      cmds("session.create").length === 1 &&
        cmds("turn.send").length === 1 &&
        cmds("plan.review").length === 1 &&
        cmds("run.start").length === 1 &&
        cmds("session.replay").length === 3 &&
        cmds("session.replay").every(
          (c) => c.sessionId === revision.sessionId,
        ) &&
        cmds("attempt.retry").length === 1 &&
        rows("workflow.graph")[0].status === "completed" &&
        events.filter((e) => e.type === "run.fact").length === 12,
      "extra_dispatch",
    );
    location.hash = "passed";
  } catch (error) {
    location.hash =
      "failed:" +
      (/^[a-z_]+$/.test(error.message) ? error.message : `step_${phase}`) +
      `_${events.length}_${facts().length}`;
  } finally {
    WebSocket.prototype.send = send;
    probe.dispose();
  }
})();
