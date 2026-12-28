// Debug smoke only. All actions go through the mounted controls.
(async () => {
  location.hash = "ack-loading";
  const one = (s) => document.querySelector(s),
    all = (s) => [...document.querySelectorAll(s)];
  const { leg, workspace, hash, retry } = window.__coraxPair;
  const offset = retry ? 4 : 0;
  const fresh = leg === "paired-plan",
    execute = leg === "paired-run",
    restore = leg === "paired-restore",
    recovery = restore || leg === "paired-revise",
    returned = leg === "paired-return" || recovery;
  const length = (restore ? 38 : returned ? 28 : 22) + offset;
  const button = (root, text) =>
    all(root + " button").find((b) => b.textContent === text && !b.disabled);
  const approve = () => button(".plan-sheet footer", "批准计划"),
    start = () => button(".plan-sheet footer", "开始执行");
  const panel = (name) => one(`.surface-options button[data-panel="${name}"]`);
  const stepButton = (id, attempt = 1) =>
    all(".instance-entry").find((b) =>
      b.textContent.includes(` · ${id} · 第 ${attempt} 次尝试 · `),
    );
  const check = (ok, reason) => {
    if (!ok) throw Error(reason);
  };
  let probe,
    phase = "init";
  async function wait(name, test) {
    phase = name;
    const begin = performance.now();
    for (;;) {
      check(!probe?.failure(), probe?.failure());
      if (test()) return;
      check(performance.now() - begin < 18000, "timeout_" + name);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  }
  const cmds = (type) => probe.commands.filter((c) => c.type === type);
  const events = () =>
    fresh ? probe.events : [...probe.replay, ...probe.events];
  const rows = (type) =>
    events()
      .filter((e) => e.type === type)
      .map((e) => e.payload);
  const facts = () => rows("run.fact");
  const draft = {
    summary: "Payment callback guards",
    risks: [],
    steps: ["guard", "notify"].map((stepId, i) => {
      const path = stepId + ".js",
        text = i
          ? "export function shouldNotify(credited) { return credited; }"
          : "export function shouldCredit(seen) { return !seen; }";
      return {
        stepId,
        title: i ? "Notification" : "Duplicate guard",
        description: `Create ${path} with exactly this single line and no trailing newline: ${text}`,
        executorProfileId: i ? "custom2" : "custom",
        dependsOn: [],
        workspaceScope: [path],
        allowedCapabilities: ["create"],
        expectedArtifacts: [path],
        acceptanceCriteria: ["Exact single line"],
        timeout: 90,
        retryPolicy: { maxRetries: retry && i === 0 ? 1 : 0 },
      };
    }),
  };
  const task = `/corax orchestrate Return this exact proposed JSON object unchanged. Keep every field and string exactly as given, including the empty risks array. No tools, files or implementation during planning. ${JSON.stringify(draft)}`;
  async function send() {
    one(".model-picker-button").click();
    const option = () =>
      one(
        '.model-picker-option[title^="remote:"][title$=":gpt-6.3-astra"]:enabled',
      );
    await wait("main_menu", option);
    const main = option().title;
    option().click();
    await wait(
      "main_selected",
      () =>
        one(".model-picker-button span")?.textContent.includes(
          "gpt-6.3-astra",
        ) && !option(),
    );
    const field = one("textarea");
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    ).set.call(field, task);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    const box = () => one(".composer-routing .ui-check"),
      picker = () =>
        one('.composer-routing .ui-select[aria-label="第二个执行模型"]');
    await wait("first_candidate", box);
    const form = () => new FormData(field.closest("form"));
    const executor = main.slice(0, 44) + "worker";
    check(!picker() && !form().get("executor"), "initial_choice");
    async function choose() {
      box().click();
      await wait(
        "single",
        () => picker() && form().get("executor") === executor,
      );
      check(!form().get("secondExecutor"), "retained_choice");
      picker().click();
      const options = () => [
        ...(document
          .getElementById(picker().getAttribute("aria-controls"))
          ?.querySelectorAll('[role=option][data-value$=":worker"]') ?? []),
      ];
      await wait("second_menu", () => options().length === 1);
      const [item] = options(),
        ref = item.dataset.value;
      check(
        item.textContent.includes("api2") && ref !== executor,
        "wrong_connection",
      );
      item.click();
      await wait(
        "second_display",
        () =>
          picker().textContent.includes("api2") &&
          !picker().hasAttribute("data-popup-open"),
      );
      await wait("second_form", () => form().get("secondExecutor") === ref);
      return ref;
    }
    const secondExecutor = await choose();
    box().click();
    await wait(
      "cleared",
      () =>
        !picker() && !form().get("executor") && !form().get("secondExecutor"),
    );
    check((await choose()) === secondExecutor, "changed_choice");
    const submit = () => one(".send-button[type=submit]:enabled");
    await wait("submit", submit);
    submit().click();
    await wait(
      "proposal",
      () => approve() && rows("turn.completed").length === 1,
    );
    const [cmd] = cmds("turn.send");
    check(
      cmds("turn.send").length === 1 &&
        cmds("session.create").length === 1 &&
        cmd.main === main &&
        cmd.executor === executor &&
        cmd.secondExecutor === secondExecutor &&
        cmd.historySource === "corax" &&
        cmd.text === task,
      "wrong_command",
    );
  }
  async function reopen() {
    const done = one(".done-heading");
    if (done?.getAttribute("aria-expanded") === "false") done.click();
    await wait(
      "restored",
      () => one('.thread-item[aria-current="page"]') && one(".plan-sheet"),
    );
    one(".sidebar-new-thread:enabled").click();
    await wait(
      "scratch",
      () =>
        all(".thread-item").length === 1 &&
        !one(".thread-item[aria-current],.plan-sheet") &&
        one("textarea:enabled"),
    );
    one(".thread-item").click();
    await wait(
      "reopened",
      () =>
        one(".plan-sheet") && probe.replay.length && (!execute || approve()),
    );
    check(
      probe.replay.length === (execute ? 7 : length) &&
        !probe.events.length &&
        cmds("session.open").some(
          (c) =>
            c.historySource === "corax" &&
            c.sessionId === probe.replay[0].sessionId,
        ),
      "replay_scope",
    );
    await stage("restart");
  }
  try {
    const { observeDelegation, exact, policy } =
      await import("/test/delegation-window.ts");
    await wait(
      "ready",
      () =>
        one(".connection-state.is-ready") &&
        one("textarea:enabled") &&
        !one(".startup-splash") &&
        one(".model-picker-button:enabled"),
    );
    await stage("ready");
    if (!fresh) await wait("initial_history", () => one(".plan-sheet"));
    probe = observeDelegation(true, returned, leg, retry);
    if (fresh) await send();
    else await reopen();
    const [plan] = rows("plan.revised"),
      r = plan.revision;
    check(
      !plan.review &&
        r.workspace === workspace &&
        !r.parentId &&
        r.mainInstance === r.plannerRef &&
        r.author === "api1 · gpt-6.3-astra" &&
        exact(r.draft, draft) &&
        exact(r.policy, {
          ...policy,
          mode: "manual",
          participation: "coordinate",
          parallel: 2,
          report: "manual",
        }) &&
        (fresh || r.hash === hash),
      "wrong_plan",
    );
    const refs = r.executors.map((e) => e.ref),
      ids = refs.map((ref) => ref.slice(7, 43));
    check(
      ids.length === 2 &&
        ids[0] !== ids[1] &&
        refs[0] === r.plannerRef.slice(0, 44) + "worker" &&
        r.executors.every(
          (e, i) =>
            e.model === "worker" &&
            e.provider === `api${i + 1}` &&
            e.harness === "api" &&
            e.id === draft.steps[i].executorProfileId &&
            e.ref === `remote:${ids[i]}:worker` &&
            all(".plan-sheet > ol > li")
              .at(i)
              ?.querySelector("small")
              ?.textContent.includes(`API [${ids[i]}]`),
        ),
      "plan_connections",
    );
    check(
      !cmds("run.start").length &&
        !cmds("plan.review").length &&
        (fresh ||
          (!cmds("turn.send").length && !cmds("session.create").length)),
      "early_request",
    );
    if (fresh) {
      check(
        rows("plan.revised").length === 1 &&
          !facts().length &&
          !rows("plan.reviewed").length,
        "early_dispatch",
      );
      await stage("first");
      location.hash = "passed";
      return;
    }
    if (execute) {
      approve().click();
      await wait(
        "approved",
        () => start() && rows("plan.reviewed").length === 1,
      );
      const [approved] = rows("plan.reviewed");
      check(
        exact(approved.revision, r) &&
          approved.review.hash === hash &&
          approved.review.decision === "approved" &&
          approved.review.actor === "local_user" &&
          !facts().length &&
          !cmds("run.start").length,
        "approval_scope",
      );
      await stage("approval");
      start().click();
    }
    if (!one(".activity-drawer.is-open")) one(".panel-toggle").click();
    await wait("agents", () => panel("agents"));
    panel("agents").click();
    await wait("monitor", () => one(".instance-filters"));
    for (const box of all('.instance-filters .ui-check[aria-checked="true"]'))
      box.click();
    await wait(
      "workers",
      () =>
        stepButton("guard") &&
        stepButton("notify") &&
        facts().filter((f) => f.state === "bound").length ===
          (retry && !execute ? 3 : 2),
    );
    for (const [i, step] of draft.steps.entries()) {
      const f = facts().find(
        (e) =>
          e.stepId === step.stepId && e.state === "bound" && e.attempt === 1,
      );
      const label = `API [${ids[i].slice(0, ids[0].slice(0, 8) === ids[1].slice(0, 8) ? 36 : 8)}] · worker`;
      check(
        f.callId &&
          f.hash === hash &&
          stepButton(step.stepId).textContent.includes(label),
        "instance_scope",
      );
      stepButton(step.stepId).click();
      await wait(
        "selection",
        () =>
          one(".instance-detail > small")?.textContent.trim() === f.callId &&
          one(".instance-detail > strong")?.textContent.includes(label),
      );
      check(
        !one(".instance-detail meter") &&
          (!(execute || (retry && i === 0)) ||
            !one(".instance-detail .api-response-receipts dd")) &&
          one(".instance-detail").textContent.includes(step.description),
        "instance_context",
      );
    }
    if (execute) {
      check(facts().length === 5, "not_concurrent");
      await stage("first");
      if (retry) {
        const { retryPairedGuard } =
          await import("/test/paired-retry-window.ts");
        await retryPairedGuard(probe, stepButton, wait, stage);
      }
    }
    await wait("completed", () => rows("workflow.graph").length === 1);
    const [graph] = rows("workflow.graph");
    check(
      graph.status === "completed" &&
        graph.hash === hash &&
        graph.nodes.length === 2 &&
        graph.artifacts.length === 2,
      "wrong_graph",
    );
    for (const [index, step] of draft.steps.entries()) {
      const i = index + 1;
      const fact = facts().find(
        (f) => f.stepId === step.stepId && f.state === "succeeded",
      );
      const bound = facts().find(
        (f) =>
          f.stepId === step.stepId &&
          f.state === "bound" &&
          f.attempt === fact.attempt,
      );
      check(
        fact.attempt === (retry && index === 0 ? 2 : 1) &&
          fact.apiResponse?.callId === bound.callId &&
          fact.apiResponse.receipt.model === `returned-${i}`,
        "receipt_scope",
      );
      stepButton(step.stepId, fact.attempt).click();
      await wait(
        "response_receipt",
        () =>
          one(".instance-detail > small")?.textContent.trim() ===
            bound.callId &&
          exact(
            all(".instance-detail .api-response-receipts dd").map(
              (e) => e.textContent,
            ),
            [
              `returned-${i}`,
              String(100 + i),
              String(2 * i),
              String(100 + 3 * i),
            ],
          ),
      );
      check(
        !one(".instance-detail meter") &&
          one(".instance-detail .api-response-receipts code")?.textContent ===
            "worker",
        "wrong_response_usage",
      );
    }
    panel("workflow").click();
    await wait("workflow", () => all(".workflow-node").length === 2);
    await stage("second");
    panel("implementation").click();
    if (restore) {
      const { chooseDropdown } = await import("/test/dropdown-window.ts");
      await wait("restored_versions", () => one(".diagram-version:enabled"));
      chooseDropdown(
        one(".diagram-version"),
        probe.replay[21 + offset].payload.id,
      );
      await wait("first_version", () =>
        one(".implementation-panel > strong")?.textContent.includes(
          graph.runId,
        ),
      );
    }
    const action = (text) => button(".implementation-panel", text);
    if (execute) {
      await wait("generate", () => action("总结最近一次运行"));
      action("总结最近一次运行").click();
    }
    await wait(
      "diagram",
      () =>
        rows("diagram.created").length === (restore ? 2 : 1) &&
        one(".diagram-scroll svg") &&
        action("业务流程图"),
    );
    action("业务流程图").click();
    await wait(
      "flow",
      () =>
        action("业务流程图")?.getAttribute("aria-pressed") === "true" &&
        one(".diagram-scroll svg rect"),
    );
    action("UML 时序图").click();
    await wait(
      "uml",
      () =>
        action("UML 时序图")?.getAttribute("aria-pressed") === "true" &&
        one(".diagram-scroll svg"),
    );
    check(
      events().length === length &&
        cmds("attempt.retry").length === Number(retry && execute) &&
        !cmds("attempt.stop").length &&
        !cmds("run.cancel").length &&
        events().every(
          (e) =>
            e.sessionId === r.sessionId && e.threadId === events()[0].threadId,
        ) &&
        ["plan.review", "run.start", "diagram.generate"].every(
          (type) => cmds(type).length === Number(execute),
        ) &&
        !cmds("turn.send").length &&
        !cmds("session.create").length,
      "extra_request",
    );
    if (leg === "paired-followup" || returned) {
      const { verifyPairedFollowup } =
        await import("/test/paired-followup-window.ts");
      await verifyPairedFollowup(probe, returned, task, wait, stage, retry);
    }
    if (recovery) {
      const { verifyPairedRecovery } =
        await import("/test/paired-recovery-window.ts");
      await verifyPairedRecovery(probe, restore, wait, stage, retry);
    }
    location.hash = "passed";
  } catch (error) {
    location.hash =
      "failed:" +
      (error?.constructor === Error && /^[a-z_]+$/.test(error.message)
        ? error.message
        : "unexpected_" + phase);
  } finally {
    probe?.dispose();
  }
})();
