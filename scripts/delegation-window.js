// Explicit desktop-smoke only. The fixed proposal is the entire approval boundary.
(async () => {
  location.hash = "ack-loading";
  const one = (s) => document.querySelector(s),
    all = (s) => [...document.querySelectorAll(s)];
  const button = (s, text) =>
    all(s).find((b) => b.textContent === text && !b.disabled);
  const planButton = (text) => button(".plan-sheet footer button", text);
  const panel = (name) => one(`.surface-options button[data-panel="${name}"]`);
  const entry = (step, n) =>
    all(".instance-entry").find((b) =>
      b.textContent.includes(` · ${step} · 第 ${n} 次尝试 · `),
    );
  const retry = () =>
    button(".instance-detail .attempt-actions button", "停止后重试");
  let phase = "startup",
    probe;
  function check(ok, name) {
    if (!ok) throw new Error(name);
  }
  async function wait(name, predicate, limit = 12000) {
    phase = name;
    const start = performance.now();
    for (;;) {
      const failed = probe?.failure();
      check(!failed, failed);
      if (predicate()) return;
      check(performance.now() - start < limit, `timeout_${name}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === `#ack-${name}`);
  }
  try {
    const { fixture, workspace } = window.__coraxDelegation;
    const { observeDelegation, exact, policy, proposal } =
      await import("/test/delegation-window.ts");
    const model = fixture ? "fixture-next" : "sunhub/gpt-6.3-astra";
    await wait(
      "connection",
      () =>
        one(".connection-state.is-ready") &&
        one("textarea:enabled") &&
        !one(".startup-splash") &&
        one(".model-picker-button:enabled"),
    );
    probe = observeDelegation();
    const events = (type) => probe.events.filter((e) => e.type === type);
    const rows = (type) => events(type).map((e) => e.payload);
    const cmds = (type) => probe.commands.filter((c) => c.type === type);
    const facts = () => rows("run.fact");
    const bound = () => facts().filter((f) => f.state === "bound");
    await stage("ready");
    one(".model-picker-button").click();
    const option = () => one(`.model-picker-option[title="${model}"]:enabled`);
    await wait("menu", option);
    const label = option().querySelector(
      ".model-picker-option-name",
    )?.textContent;
    option().click();
    await wait(
      "chosen",
      () =>
        label &&
        one(".model-picker-button")
          ?.getAttribute("aria-label")
          ?.includes(label) &&
        !option(),
    );
    const text = `/corax orchestrate Return this exact proposed JSON object unchanged, with all strings and fields as given. Do not use tools, access files or perform the steps. Both independent steps must use the codex profile. ${JSON.stringify(proposal)}`;
    const field = one("textarea:enabled");
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "send",
      () => field.value === text && one(".send-button[type=submit]:enabled"),
    );
    one(".send-button[type=submit]").click();
    await wait(
      "proposal",
      () =>
        planButton("批准计划") &&
        rows("plan.revised").length &&
        events("turn.completed").length,
      125000,
    );
    const [turn] = cmds("turn.send"),
      [start] = events("turn.started"),
      [view] = rows("plan.revised");
    const rev = view.revision,
      main = {
        nativeThread: start.payload.nativeThread,
        nativeTurn: start.turnId,
      };
    const single = () =>
      events("turn.started").length === 1 &&
      events("turn.completed").length === 1 &&
      events("turn.completed")[0].turnId === main.nativeTurn &&
      rows("plan.revised").length === 1 &&
      cmds("session.create").length === 1 &&
      cmds("turn.send").length === 1 &&
      probe.events.every(
        (e) => e.sessionId === turn.sessionId && e.threadId === start.threadId,
      );
    check(
      single() &&
        turn.text === text &&
        turn.historySource === "corax" &&
        turn.selection?.id === model &&
        start.payload.source === "native" &&
        start.payload.main === "codex" &&
        start.payload.model === model &&
        main.nativeThread &&
        main.nativeTurn,
      "main_scope",
    );
    check(
      !view.review &&
        rev.sessionId === turn.sessionId &&
        rev.workspace === workspace &&
        !rev.plannerRef &&
        rev.parentId === null &&
        rev.author === model &&
        rev.mainInstance?.endsWith(`:${main.nativeThread}`) &&
        exact(rev.draft, proposal) &&
        exact(rev.policy, policy),
      "plan_scope",
    );
    const [executor] = rev.executors;
    check(
      rev.executors.length === 1 &&
        executor.id === "codex" &&
        executor.harness === "codex" &&
        executor.model === model &&
        !executor.ref &&
        executor.version === "0.177.4",
      "executor_scope",
    );
    const untouched = () => !facts().length && !cmds("run.start").length;
    check(
      untouched() &&
        !cmds("plan.review").length &&
        !rows("plan.reviewed").length,
      "early_dispatch",
    );
    planButton("批准计划").click();
    await wait(
      "review",
      () => planButton("开始执行") && rows("plan.reviewed").length,
    );
    const [{ review, revision }] = rows("plan.reviewed");
    check(
      single() &&
        untouched() &&
        rows("plan.reviewed").length === 1 &&
        cmds("plan.review").length === 1 &&
        exact(revision, rev) &&
        review.actor === "local_user" &&
        review.decision === "approved" &&
        review.hash === rev.hash &&
        review.revisionId === rev.revisionId &&
        review.workspace === workspace &&
        review.sessionId === rev.sessionId,
      "review_scope",
    );
    planButton("开始执行").click();
    if (!one(".activity-drawer.is-open")) one(".panel-toggle").click();
    await wait("drawer", () => panel("agents"));
    panel("agents").click();
    const identity = (f) => `${f.nativeThread} ${f.nativeTurn}`;
    const selected = (f) =>
      all(".instance-detail > small").some(
        (el) => el.textContent === identity(f),
      );
    await wait(
      "concurrent",
      () =>
        bound().length === 2 &&
        entry("guard", 1) &&
        entry("notify", 1) &&
        (!fixture ||
          rows("agent.observed").some((o) => o.origin?.stepId === "notify")),
      45000,
    );
    const guard = bound().find((f) => f.stepId === "guard"),
      notify = bound().find((f) => f.stepId === "notify");
    check(
      [guard, notify].every(
        (f) =>
          f?.attempt === 1 &&
          f.model === model &&
          f.hash === rev.hash &&
          f.nativeThread &&
          f.nativeTurn,
      ) && guard.nativeThread !== notify.nativeThread,
      "original_bindings",
    );
    entry("notify", 1).click();
    await wait("sibling", () => selected(notify));
    entry("guard", 1).click();
    await wait("target", () => selected(guard) && retry());
    check(
      facts().length === 5 && !cmds("attempt.retry").length,
      "not_overlapping",
    );
    retry().click();
    await stage("first");
    await wait("completion", () => rows("workflow.graph").length, 135000);
    await wait("assessment", () => rows("workflow.assessed").length, 55000);
    const [graph] = rows("workflow.graph"),
      [assessment] = rows("workflow.assessed"),
      [request] = cmds("attempt.retry");
    check(
      single() &&
        cmds("run.start").length === 1 &&
        cmds("attempt.retry").length === 1 &&
        request.stepId === "guard" &&
        request.attempt === 1 &&
        request.runId === guard.runId &&
        request.hash === rev.hash &&
        request.revisionId === rev.revisionId &&
        request.sessionId === turn.sessionId &&
        [
          "attempt.stop",
          "run.cancel",
          "turn.interrupt",
          "approval.respond",
        ].every((t) => !cmds(t).length),
      "wrong_target",
    );
    check(
      graph.status === "completed" &&
        graph.hash === rev.hash &&
        graph.runId === guard.runId &&
        assessment.runId === graph.runId &&
        assessment.hash === graph.hash &&
        assessment.summary &&
        bound().length === 3 &&
        selected(guard) &&
        !retry(),
      "terminal_scope",
    );
    await stage("second");
    for (const f of [...bound(), main]) {
      const row = f.stepId
        ? entry(f.stepId, f.attempt)
        : all(".instance-entry").find((b) => !b.textContent.includes("次尝试"));
      check(row, "missing_entry");
      row.click();
      await wait("identity", () => selected(f));
      const sample = rows("agent.observed").findLast(
        (o) =>
          o.nativeThread === f.nativeThread && o.nativeTurn === f.nativeTurn,
      );
      const data = all(".instance-detail .usage-inspector > dl > dd").map(
        (d) => d.textContent,
      );
      const meter = one(".instance-detail .usage-inspector meter");
      if (!sample) {
        check(
          f === guard && !data.length && !meter,
          "missing_or_borrowed_usage",
        );
        continue;
      }
      const u = sample.usage;
      const percent =
        u.window && u.input <= u.window
          ? Math.floor((100 * u.input) / u.window)
          : null;
      check(
        exact(
          data,
          [u.input, u.window, u.total].map(
            (n) => n?.toLocaleString("zh-CN") ?? "—",
          ),
        ) && (percent === null ? !meter : meter?.value === percent),
        "wrong_usage",
      );
    }
    panel("workflow").click();
    await wait(
      "graph",
      () =>
        all(".workflow-node").length === 2 &&
        one(".workflow")?.textContent.includes(assessment.summary),
    );
    location.hash = "passed";
  } catch (error) {
    location.hash =
      "failed:" +
      (error?.constructor === Error && /^[a-z_]+$/.test(error.message)
        ? error.message
        : `unexpected_${phase}`);
  } finally {
    probe?.dispose();
  }
})();
