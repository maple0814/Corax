// Debug WebView only. Observe the app's traffic; business requests originate at buttons.
(async () => {
  const one = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const send = WebSocket.prototype.send;
  location.hash = "ack-loading";
  const { watchIntervention } =
    await import("/test/intervention-replay-window.ts").catch((error) => {
      location.hash = "failed:load_probe";
      throw error;
    });
  const probe = watchIntervention();
  const { sockets, events, missed } = probe;
  const requests = [];
  const rows = (type) =>
    events.filter((e) => e.type === type).map((e) => e.payload);
  const cmds = (type) => requests.filter((c) => c.type === type);
  const button = (s, text) =>
    all(s).find((b) => b.textContent === text && !b.disabled);
  const planButton = (text) => button(".plan-sheet footer button", text);
  const bindings = () =>
    rows("run.fact").filter((row) => row.state === "bound");
  const detail = () =>
    all(".instance-detail > small").map((el) => el.textContent);
  const retry = () =>
    button(".instance-detail .attempt-actions button", "停止后重试");
  let phase = "startup";
  function check(value, reason) {
    if (!value) throw Error(reason);
  }
  async function wait(name, predicate) {
    phase = name;
    const start = performance.now();
    while (!predicate()) {
      check(
        performance.now() - start < 12000,
        `timeout_${name}_${[".corax-shell", ".connection-state.is-error", ".connection-state.is-ready", ".project-row", ".error-banner", "textarea", "textarea:enabled", "vite-error-overlay"].map((s) => Number(!!one(s))).join("")}`,
      );
      await new Promise((resolve) => {
        const observer = new MutationObserver(done);
        const timer = setTimeout(done, 50);
        function done() {
          observer.disconnect();
          clearTimeout(timer);
          resolve();
        }
        observer.observe(document.documentElement, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
      });
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === `#ack-${name}`);
  }
  try {
    await wait(
      "connection",
      () => one(".connection-state.is-ready") && one("textarea:enabled"),
    );
    WebSocket.prototype.send = function (raw) {
      if (this.url === "ws://127.0.0.1:4310/ws" && typeof raw === "string") {
        requests.push(probe.observe(this, raw));
      }
      return send.call(this, raw);
    };
    await stage("ready");
    await wait(
      "model",
      () => !one(".startup-splash") && one(".model-picker-button:enabled"),
    );
    one(".model-picker-button").click();
    const chosen = '.model-picker-option[title="fixture-next"]';
    await wait("menu", () => one(chosen));
    const chosenName = one(chosen).querySelector(
      ".model-picker-option-name",
    )?.textContent;
    one(chosen).click();
    await wait(
      "chosen",
      () =>
        chosenName &&
        !one(chosen) &&
        one(".model-picker-button")
          ?.getAttribute("aria-label")
          ?.includes(chosenName),
    );
    const draft = "/corax orchestrate CORAX_TWO_CHECKS";
    const composer = () => one(".composer-surface textarea");
    const locked = () =>
      composer()?.readOnly &&
      !one(".composer-surface .send-button[type=submit]:enabled");
    const field = composer();
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(field, draft);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "send",
      () => field.value === draft && one(".send-button[type=submit]:enabled"),
    );
    one(".send-button[type=submit]").click();
    await wait(
      "plan",
      () => planButton("批准计划") && rows("plan.revised").length === 1,
    );
    const { revision: rev } = rows("plan.revised")[0];
    const [turn] = cmds("turn.send");
    check(
      turn.historySource === "corax" &&
        turn.selection?.id === "fixture-next" &&
        turn.text === draft &&
        rev.sessionId === turn.sessionId &&
        rev.author === "fixture-next" &&
        rev.draft.summary === "并行核对" &&
        rev.draft.steps.map((s) => s.stepId).join() === "guard,notify" &&
        rev.draft.steps.every(
          (s) =>
            s.executorProfileId === "codex" &&
            s.allowedCapabilities.join() === "read" &&
            !s.workspaceScope.length &&
            !s.expectedArtifacts.length &&
            !s.dependsOn.length &&
            s.retryPolicy.maxRetries === 1,
        ) &&
        !rows("run.fact").length &&
        !cmds("run.start").length,
      "plan_scope",
    );
    check(locked(), "review_unlocked");
    planButton("批准计划").click();
    await wait(
      "approval",
      () => planButton("开始执行") && rows("plan.reviewed").length === 1,
    );
    const { review } = rows("plan.reviewed")[0];
    check(
      review.actor === "local_user" &&
        review.decision === "approved" &&
        review.hash === rev.hash &&
        review.revisionId === rev.revisionId &&
        !rows("run.fact").length &&
        !cmds("run.start").length,
      "review_scope",
    );
    check(locked(), "approved_unlocked");
    planButton("开始执行").click();
    await wait("concurrent", () => bindings().length === 2);
    check(locked(), "run_unlocked");
    const chips = () => all(".composer-dock .task-chip");
    await wait(
      "tasks",
      () => chips().length === 2 && !one(".app-sidebar .task-chip"),
    );
    const targetChip = chips().find((b) =>
      b.getAttribute("aria-label").includes(" · guard · "),
    );
    check(
      targetChip &&
        targetChip.getBoundingClientRect().bottom <=
          one(".composer-surface").getBoundingClientRect().top,
      "task_location",
    );
    targetChip.click();
    await wait("task_target", () =>
      detail().some((text) => text.endsWith(" guard-1")),
    );
    const panel = (name) =>
      one(`.surface-options button[data-panel="${name}"]`);
    const choosePanel = async (name) => {
      await wait("drawer", () => one(".desk-picker")?.offsetWidth);
      if (one(".desk-picker").getAttribute("aria-expanded") === "false")
        one(".desk-picker").click();
      await wait("panel_visible", () => panel(name)?.offsetWidth);
      panel(name).click();
    };
    await choosePanel("agents");
    const entry = (step, n) =>
      all(".instance-entry").find((b) =>
        b.textContent.includes(` · ${step} · 第 ${n} 次尝试 · `),
      );
    await wait("instances", () => entry("guard", 1) && entry("notify", 1));
    const ask = (step) =>
      entry(step, 1)?.parentElement.querySelector(".instance-entry-ask");
    const bound = (id) => bindings().find((f) => f.nativeTurn === id);
    const sibling = bound("notify-1");
    entry("notify", 1).click();
    await wait(
      "select_sibling",
      () =>
        detail().includes(`${sibling.nativeThread} notify-1`) && ask("guard"),
    );
    ask("guard").click();
    const original = bound("guard-1");
    const receipt = `${original.nativeThread} guard-1`;
    await wait("selected", () => detail().includes(receipt) && retry());
    check(
      bound("notify-1")?.nativeThread !== original.nativeThread &&
        rows("run.fact").length === 5,
      "not_overlapping",
    );
    const steer = () => one(".attempt-steering input");
    const received = () =>
      one(".steering-receipt")?.textContent.includes("运行时已受理");
    await wait(
      "can_steer",
      () => steer() && document.activeElement === steer(),
    );
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(steer(), "CHECK_ONLY_GUARD");
    steer().dispatchEvent(new Event("input", { bubbles: true }));
    await wait("clarification", () =>
      button(".attempt-steering button", "追加指令"),
    );
    button(".attempt-steering button", "追加指令").click();
    await wait("steering_receipt", () => received() && retry() && !steer());
    const [extra] = cmds("attempt.steer");
    check(
      !ask("guard") &&
        !!ask("notify") &&
        extra.text === "CHECK_ONLY_GUARD" &&
        extra.nativeTurn === "guard-1" &&
        extra.nativeThread === original.nativeThread &&
        extra.hash === rev.hash &&
        extra.stepId === "guard" &&
        extra.runId === original.runId &&
        extra.attempt === 1 &&
        rows("attempt.steering")
          .map((x) => x.status)
          .join() === "pending,accepted",
      "steering_scope",
    );
    entry("notify", 1).click();
    await wait("sibling", () => steer() && !steer().value && !received());
    entry("guard", 1).click();
    await wait("pinned", () => received() && retry());
    await stage("first");
    const first = [...sockets.keys()][0];
    first.close(1000, "fixture");
    await wait(
      "offline",
      () =>
        one(".header-reconnect") &&
        first.readyState === WebSocket.CLOSED &&
        !ask("notify") &&
        !steer() &&
        !retry(),
    );
    one(".header-reconnect").click();
    await wait(
      "restored",
      () =>
        sockets.size === 2 &&
        probe.received() &&
        detail().includes(receipt) &&
        retry() &&
        entry("notify", 1),
    );
    probe.verify(1, turn.sessionId);
    check(received() && !cmds("attempt.retry").length, "automatic_retry");
    await stage("restart");
    retry().click();
    await wait(
      "replacement",
      () => bound("guard-2") && missed.at(-1)?.type === "workflow.assessed",
    );
    check(
      missed[0].type === "run.fact" &&
        missed[0].payload.index === 6 &&
        missed.filter((e) => e.type === "run.fact").length === 7 &&
        missed.filter((e) => e.type === "workflow.graph").length === 1 &&
        !entry("guard", 2) &&
        detail().includes(receipt),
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
    probe.verify(2, turn.sessionId);
    const [request] = cmds("attempt.retry");
    check(
      request.stepId === "guard" &&
        request.attempt === 1 &&
        request.sessionId === turn.sessionId &&
        request.runId === original.runId &&
        request.hash === rev.hash &&
        request.revisionId === rev.revisionId &&
        cmds("attempt.retry").length === 1 &&
        !cmds("attempt.stop").length &&
        !cmds("run.cancel").length &&
        new Set(bindings().map((f) => f.nativeThread)).size === 3 &&
        bindings().length === 3,
      "attempt_target",
    );
    await wait(
      "assessment",
      () =>
        rows("workflow.assessed").length === 1 &&
        entry("guard", 2) &&
        entry("notify", 1),
    );
    check(
      detail().includes(receipt) &&
        !chips().length &&
        !ask("guard") &&
        !ask("notify") &&
        !steer() &&
        !retry() &&
        received() &&
        cmds("attempt.steer").length === 1 &&
        rows("attempt.steering").length === 2 &&
        rows("workflow.assessed")[0].result === "evidence_only",
      "result_scope",
    );
    await wait(
      "composer_restored",
      () => !!composer() && !composer().readOnly && !composer().disabled,
    );
    await stage("second");
    entry("guard", 2).click();
    await wait("new_identity", () =>
      detail().includes(`${bound("guard-2").nativeThread} guard-2`),
    );
    check(!one(".steering-receipt"), "stale_steer");
    await choosePanel("workflow");
    const workflow = '.work-panel-content[data-panel="workflow"] .workflow';
    await wait("workflow_panel", () => one(workflow));
    await wait(
      "graph_nodes",
      () => all(`${workflow} .workflow-node`).length === 2,
    );
    const [graph] = rows("workflow.graph");
    check(
      graph.nodes.every(({ stepId }) =>
        all(`${workflow} .workflow-node`).some(
          (node) => node.id === `${graph.runId}-${stepId}`,
        ),
      ),
      "graph_node_scope",
    );
    check(
      one(workflow).textContent.includes("已核对两项记录"),
      "graph_summary",
    );
    check(
      cmds("session.create").length === 1 &&
        cmds("turn.send").length === 1 &&
        cmds("plan.review").length === 1 &&
        cmds("run.start").length === 1 &&
        cmds("session.replay").length === 3 &&
        cmds("session.replay").every((c) => c.sessionId === turn.sessionId) &&
        cmds("attempt.retry").length === 1 &&
        rows("workflow.graph")[0].status === "completed" &&
        !cmds("turn.interrupt").length,
      "extra_dispatch",
    );
    location.hash = "passed";
  } catch (error) {
    location.hash =
      "failed:" +
      (/^[a-z_0-9]+$/.test(error.message) ? error.message : `step_${phase}`) +
      `_${events.length}_${bindings().length}`;
  } finally {
    WebSocket.prototype.send = send;
    probe.dispose();
  }
})();
