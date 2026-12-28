// Debug-only F2. Hold genuine review and export replies through navigation;
// never synthesize a command, receipt or model response.
(async () => {
  async function dropdown(trigger, value) {
    if (!trigger.hasAttribute("data-popup-open")) trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const list = document.getElementById(trigger.getAttribute("aria-controls"));
    const items = Array.from(list.querySelectorAll("[role=option]"));
    if (value === undefined) {
      trigger.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      return items.map((item) => ({
        value: item.dataset.value,
        textContent: item.textContent,
      }));
    }
    const item =
      typeof value === "number"
        ? items[value]
        : items.find((item) => item.dataset.value === value);
    if (!item || item.hasAttribute("data-disabled"))
      throw Error("dropdown_option");
    item.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const one = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const button = (text) =>
    all(".implementation-panel button").find(
      (b) => b.textContent === text && !b.disabled,
    );
  const pressed = (text) =>
    button(text)?.getAttribute("aria-pressed") === "true";
  const version = () => one(".implementation-panel .diagram-version");
  const output = () =>
    one(".implementation-panel pre[role=status]")?.textContent;
  async function compareSource(previous, current, sign) {
    await wait("source_diff_ready", () => button("与上一版比较文件源码"));
    button("与上一版比较文件源码").click();
    await wait("source_diff_rows", () => one(".source-diff pre"));
    const request = commands.filter((c) => c?.type === "diagram.diff").at(-1);
    const body = one(".source-diff").textContent;
    check(
      request?.previous === previous.id &&
        request.id === current.id &&
        body.includes(previous.files[0].digest.slice(0, 12)) &&
        body.includes(current.files[0].digest.slice(0, 12)) &&
        output()
          .split("\n")
          .some(
            (line) =>
              line.startsWith(`${sign} 3 [LF]`) &&
              line.includes("if (ledger.has(id)) return false;"),
          ),
      "source_diff_direction",
    );
  }
  const send = WebSocket.prototype.send;
  const events = [],
    commands = [],
    snapshots = [];
  const reviews = [],
    replies = new Map();
  let app,
    staleReview,
    comparison,
    exportRequest,
    exportResult,
    phase = "init";
  const of = (type) => events.filter((e) => e.type === type);
  const frame = (watchCommit = false) =>
    new Promise((resolve) => {
      const fallback = setTimeout(done, 100);
      const animation = requestAnimationFrame(done);
      // Inspect committed DOM and native acknowledgements without waiting for
      // a paint in a covered window. Explicit frame checks still wait as before.
      const observer = watchCommit ? new MutationObserver(done) : undefined;
      if (observer) {
        addEventListener("hashchange", done);
        observer.observe(document.documentElement, {
          attributes: true,
          childList: true,
          characterData: true,
          subtree: true,
        });
      }
      function done() {
        observer?.disconnect();
        removeEventListener("hashchange", done);
        clearTimeout(fallback);
        cancelAnimationFrame(animation);
        resolve();
      }
    });
  const check = (ok, why) => {
    if (!ok) throw new Error(why);
  };
  async function wait(label, condition, ms = 8000) {
    phase = label;
    const start = performance.now();
    while (!condition()) {
      check(performance.now() - start < ms, "timeout_" + label);
      await frame(true);
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  }
  function edit(field, text) {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    ).set.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  async function panel() {
    one(".panel-toggle").click();
    await wait("surfaces", () =>
      one(".surface-options button[data-panel=implementation]"),
    );
    one(".surface-options button[data-panel=implementation]").click();
    await wait("panel", () => one(".implementation-panel > label input"));
  }
  async function generate(count) {
    await wait("generate", () => button("总结最近一次运行"));
    button("总结最近一次运行").click();
    await wait(
      "snapshot",
      () =>
        of("diagram.created").length === count &&
        Number(version()?.dataset.optionCount) === count &&
        Number(version().dataset.selectedIndex) === count - 1 &&
        button("查看此行源码"),
    );
    const r = of("diagram.created").at(-1).payload;
    check(
      r.source === "native" &&
        r.files.length === 1 &&
        r.files[0].path === "payments/callback.js" &&
        /^[a-f0-9]{64}$/.test(r.files[0].directoryDigest) &&
        r.basis === "t-third" &&
        r.tests === "unknown" &&
        !r.gaps.length &&
        r.id === version().value,
      "snapshot_scope",
    );
    return r;
  }
  async function focus(target) {
    edit(one(".diagram-canvas input[type=search]"), target);
    await wait("find", () =>
      all(".diagram-list button").some((b) => b.textContent.includes(target)),
    );
    const found = all(".diagram-list button").find((b) =>
      b.textContent.includes(target),
    );
    found.focus();
    check(document.activeElement === found, "focus");
    found.click();
    await wait("selected", () => found.getAttribute("aria-pressed") === "true");
  }
  async function opinion(text, n) {
    button(text).click();
    await wait(
      "opinion",
      () => pressed(text) && of("diagram.reviewed").length === n,
    );
    check(
      of("diagram.reviewed").at(-1).payload.id === version().value,
      "opinion_scope",
    );
  }
  const reviewFailure = () =>
    one(".implementation-panel [role=alert]")?.textContent;
  async function filteredSelection() {
    const before = commands.length;
    for (const [query, any] of [
      ["observe", true],
      ["noMatchingCallbackNode", false],
    ]) {
      edit(one(".diagram-canvas input[type=search]"), query);
      await wait("filtered_results", () =>
        any
          ? all(".diagram-list button").length > 0 &&
            all(".diagram-list button").every((b) =>
              b.textContent.includes(query),
            )
          : !one(".diagram-list button"),
      );
      check(
        !one(".diagram-list [aria-pressed=true]") &&
          !one(".diagram-scroll .selected"),
        "filtered_selection",
      );
      check(
        !["查看此行源码", "认可此节点", "指出遗漏", "在原对话中要求修订"].some(
          button,
        ) && !output(),
        "filtered_node_controls",
      );
      check(
        button("脱敏导出 · SVG") && commands.length === before,
        "filtered_export",
      );
    }
    const symbol = all(".diagram-scroll g text").find((el) =>
      el.textContent.includes("ledger.credit"),
    );
    symbol.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await wait(
      "diagram_pick",
      () =>
        !one(".diagram-canvas input[type=search]").value &&
        one(".diagram-list [aria-pressed=true]")?.textContent.includes(
          "ledger.credit",
        ),
    );
    check(
      commands.length === before && button("查看此行源码"),
      "diagram_pick_command",
    );
  }
  try {
    location.hash = "ack-loading";
    await wait(
      "ready",
      () => one(".connection-state.is-ready") && one("textarea:enabled"),
      25000,
    );
    WebSocket.prototype.send = function (raw) {
      if (this.url === "ws://127.0.0.1:4310/ws" && typeof raw === "string") {
        const { command: cmd, requestId } = JSON.parse(raw);
        if (cmd?.type === "diagram.review") reviews.push(requestId);
        if (cmd?.type === "diagram.export") exportRequest = requestId;
        commands.push(cmd);
        if (!app && cmd?.type === "session.create") {
          app = { socket: this, original: this.onmessage };
          this.onmessage = function (message) {
            const msg = JSON.parse(message.data);
            if (msg.kind === "event") events.push(msg.event);
            if (msg.kind === "result" && msg.ok && msg.diagramSnapshot)
              snapshots.push(msg.diagramSnapshot);
            if (msg.kind === "result" && msg.sourceDiff) comparison = msg;
            if (msg.kind === "result" && reviews.includes(msg.requestId))
              replies.set(msg.requestId, msg.ok ? "ok" : msg.error?.code);
            if (
              msg.kind === "result" &&
              reviews.length === 2 &&
              msg.requestId === reviews[1] &&
              msg.error?.code === "evidence_stale"
            ) {
              staleReview = message;
              return;
            }
            if (
              msg.kind === "result" &&
              exportRequest &&
              msg.requestId === exportRequest
            ) {
              exportResult = { message, name: msg.reportName };
              return;
            }
            return app.original.call(this, message);
          };
        }
      }
      return send.call(this, raw);
    };
    await stage("ready");
    // The splash owns the first Escape until skipped or finished.
    one(".startup-splash")?.click();
    await wait("workbench", () => !one(".startup-splash"));
    edit(one("textarea:enabled"), "CORAX_PREVIOUS_F2");
    await wait("prior_submit", () => one(".send-button[type=submit]:enabled"));
    one(".send-button[type=submit]").click();
    await wait(
      "prior_turn",
      () => of("turn.completed").length === 1 && one("textarea:enabled"),
    );
    edit(one("textarea:enabled"), "CORAX_VIEW_F2");
    await wait("submit", () => one(".send-button[type=submit]:enabled"));
    one(".send-button[type=submit]").click();
    await wait(
      "turn",
      () => of("turn.completed").length === 2 && one("textarea:enabled"),
    );
    await panel();
    edit(one(".implementation-panel > label input"), "payments/callback.js");
    await frame();
    const a = await generate(1);
    check(!button("与上一版比较文件源码"), "source_diff_without_base");
    const guarded = a.actions.findIndex(
      (x) => x.kind === "condition" && x.to === "ok",
    );
    check(
      guarded > 0 &&
        a.actions[guarded + 1].to === "observe" &&
        a.actions[guarded + 1].depth === a.actions[guarded].depth + 1,
      "short_circuit_branch",
    );
    check(
      !a.actions.some((x) => x.to === "ledger.has") &&
        a.actions.some((x) => x.to === "ledger.credit") &&
        pressed("UML 时序图"),
      "first_version",
    );
    const heads = all('.diagram-scroll g > text[y="24"]');
    const laneX = (name) =>
      heads.find((el) => el.textContent === name)?.getAttribute("x");
    const external = laneX("调用方");
    const literal = laneX("caller");
    const arrows = all(".diagram-scroll path[marker-end]");
    check(
      external &&
        literal &&
        external !== literal &&
        arrows.at(-2)?.getAttribute("d")?.startsWith(`M${external} `) &&
        arrows.at(-2)?.getAttribute("d")?.endsWith(`H${literal}`) &&
        arrows.at(-1)?.getAttribute("d")?.startsWith(`M${literal} `) &&
        arrows.at(-1)?.getAttribute("d")?.endsWith(`H${external}`) &&
        arrows.at(-1)?.hasAttribute("stroke-dasharray"),
      "diagram_caller_lanes",
    );
    button("业务流程图").click();
    await wait(
      "flow",
      () => pressed("业务流程图") && one(".diagram-scroll svg rect"),
    );
    const { verifyJoinedBranches } =
      await import("/test/diagram-branches-window.ts");
    await verifyJoinedBranches(a, wait);
    await focus("ledger.credit");
    await filteredSelection();
    await opinion("指出遗漏", 1);
    await stage("first");
    await wait("source_enabled", () => button("查看此行源码"));
    button("查看此行源码").click();
    await wait("stale", () => output()?.includes("文件版本已变化"));
    button("认可此节点").click();
    await wait("held_review", () => staleReview);
    await focus("observe");
    check(!button("认可此节点") && !output(), "review_pending_target");
    app.original.call(app.socket, staleReview);
    await wait("stale_review", () => button("认可此节点"));
    const failedNode = of("diagram.reviewed")[0].payload.node;
    check(
      reviewFailure()?.includes("文件版本已变化") &&
        reviewFailure().includes(`#${failedNode + 1}`) &&
        reviewFailure().includes("ledger.credit") &&
        !output(),
      "lost_review_failure",
    );
    await focus("ledger.credit");
    check(reviewFailure()?.includes("ledger.credit"), "lost_failure_on_return");
    check(replies.get(reviews[1]) === "evidence_stale", "stale_result");
    check(of("diagram.reviewed").length === 1, "stale_event");
    check(pressed("指出遗漏"), "stale_opinion");
    const b = await generate(2);
    check(!reviewFailure(), "review_failure_wrong_version");
    check(
      b.files[0].digest !== a.files[0].digest &&
        b.actions.some((x) => x.to === "ledger.has"),
      "fixed_source",
    );
    const details = all(".implementation-panel details").find(
      (el) => el.querySelector("summary")?.textContent === "与上一版比较",
    );
    details.querySelector("summary").click();
    await wait(
      "compare",
      () =>
        details.open &&
        details.innerText.includes("ledger.has") &&
        details.innerText.includes("payments/callback.js:3"),
    );
    const diff = details.querySelector("pre").textContent;
    check(
      /− payments\/callback\.js:9.*record.*异常.*捕获 fault.*payments\/callback\.js:9/.test(
        diff,
      ) && !/save|notify/.test(diff),
      "moved_error_edge",
    );
    await focus("ledger.has");
    button("查看此行源码").click();
    await wait("source", () =>
      output()?.includes("if (ledger.has(id)) return false;"),
    );
    await compareSource(a, b, "+");
    await opinion("认可此节点", 2);
    await wait("expand", () => button("放大查看"));
    button("放大查看").click();
    await wait("large", () => {
      const dialog = one("dialog.diagram-large[data-open]");
      return (
        dialog &&
        dialog.querySelector(".attempt-actions button") ===
          document.activeElement
      );
    }).catch(() => {
      throw Error(
        [
          "large",
          one("dialog.diagram-large[data-open]") ? "open" : "absent",
          document.activeElement === document.body ? "body" : "control",
          document.hidden ? "hidden" : "visible",
          document.hasFocus() ? "focused" : "blurred",
        ].join("_"),
      );
    });
    version().focus();
    await frame();
    check(
      one(".diagram-large").contains(document.activeElement),
      "focus_leaked",
    );
    const range = one(".diagram-large input[type=range]");
    edit(range, "140");
    await wait("zoom", () =>
      one(".diagram-large label").textContent.includes("140%"),
    );
    range.focus();
    for (const composing of [true, false]) {
      const ime = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
        isComposing: composing,
      });
      if (!composing) Object.defineProperty(ime, "keyCode", { value: 229 });
      range.dispatchEvent(ime);
      await frame();
      check(
        ime.defaultPrevented &&
          one("dialog.diagram-large[data-open]") &&
          document.activeElement === range &&
          version()?.value === b.id,
        "ime_diagram_closed",
      );
    }
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    range.dispatchEvent(escape);
    check(escape.defaultPrevented, "escape_unhandled");
    await wait("small", () => !one(".diagram-large"));
    check(version()?.value === b.id, "escape_closed_panel");
    check(document.activeElement === button("放大查看"), "focus_not_restored");
    button("脱敏导出 · SVG").click();
    await wait("export_reply", () => exportResult);
    check(
      /^report-[a-f0-9-]{36}\.svg$/.test(exportResult.name),
      "export_failed",
    );
    await focus("ledger.credit");
    await dropdown(version(), a.id);
    await wait(
      "previous_version",
      () => version()?.value === a.id && !pressed("认可此节点"),
    );
    check(
      reviewFailure()?.includes("ledger.credit"),
      "review_failure_wrong_node",
    );
    app.original.call(app.socket, exportResult.message);
    await wait("export_delivered", () => button("脱敏导出 · SVG"));
    const receipt = () =>
      one(".implementation-panel small[role=status]")?.textContent;
    check(!receipt(), "export_wrong_version");
    await dropdown(version(), b.id);
    await wait(
      "export_receipt",
      () =>
        receipt()?.includes(exportResult.name) &&
        receipt().includes("UML 时序图 · SVG"),
    );
    await focus("ledger.has");
    check(receipt()?.includes(exportResult.name), "export_wrong_node");
    await stage("second");
    const c = await generate(3);
    check(
      c.files[0].digest === a.files[0].digest && c.id !== a.id && c.id !== b.id,
      "revert",
    );
    const choices = await dropdown(version());
    check(
      [a, b, c].every((r, i) =>
        choices[i].textContent.includes(r.id.slice(0, 12)),
      ),
      "version_label",
    );
    await focus("ledger.credit");
    check(!pressed("指出遗漏") && !pressed("认可此节点"), "inherited_review");
    await compareSource(b, c, "−");
    one(".activity-drawer-close").click();
    await wait("close", () => !one(".activity-drawer.is-open"));
    await panel();
    await wait(
      "versions",
      () =>
        version()?.value === c.id &&
        Number(version()?.dataset.optionCount) === 3,
    );
    for (const [v, label, decision] of [
      [a, "ledger.credit", "指出遗漏"],
      [b, "ledger.has", "认可此节点"],
    ]) {
      await dropdown(version(), v.id);
      await frame();
      await focus(label);
      await wait("opinion_replay", () => pressed(decision));
    }
    button("与上一版比较文件源码").click();
    await wait("source_diff_stale", () => output()?.includes("文件版本已变化"));
    check(!one(".source-diff"), "source_diff_stale_body");
    button("在原对话中要求修订").click();
    await wait(
      "draft",
      () =>
        one("textarea")?.value.startsWith(
          "我已认可图中的这个节点。请复核相关实现，说明是否还需调整。 · 实现版本 ",
        ) &&
        one("textarea").value.includes("payments/callback.js:3") &&
        one("textarea").value.includes(b.id.slice(0, 12)) &&
        one("textarea").value.includes(b.files[0].digest.slice(0, 12)),
    );
    check(
      all(".thread-item").length === 1 &&
        new Set(events.map((e) => e.sessionId)).size === 1 &&
        of("turn.started").length === 2 &&
        of("diagram.reviewed").length === 2 &&
        !of("run.fact").length &&
        !of("plan.revised").length &&
        commands.filter((c) => c?.type === "diagram.diff").length === 3 &&
        commands.filter((c) => c?.type === "diagram.export").length === 1 &&
        commands.filter((c) => c?.type === "turn.send").length === 2,
      "extra_dispatch",
    );
    const draft = one("textarea").value;
    await panel();
    const basis = one(".diagram-basis .ui-select");
    const options = await dropdown(basis);
    const first = of("turn.started")[0],
      end = of("turn.completed")[0];
    check(
      options.length === 3 &&
        options[2].textContent.includes(`#${first.seq}–#${end.seq}`) &&
        !snapshots.length,
      "prior_range",
    );
    await dropdown(basis, options[2].value);
    edit(one(".implementation-panel > label input"), "payments/callback.js");
    await wait("prior_ready", () => button("总结所选轮次"));
    button("总结所选轮次").click();
    await wait(
      "prior_created",
      () =>
        snapshots.length === 1 &&
        of("diagram.created").length === 4 &&
        version()?.value === snapshots[0].id,
    );
    const earlier = of("diagram.created")[3].payload;
    const previousTest = of("activity.updated").find(
      (e) => e.turnId === first.turnId && e.payload.kind === "command",
    );
    check(
      earlier.basis === first.turnId &&
        first.turnId === "t-previous" &&
        earlier.files[0].digest === c.files[0].digest &&
        earlier.files[0].path === "payments/callback.js" &&
        earlier.files[0].directoryDigest === c.files[0].directoryDigest &&
        earlier.tests.length === 1 &&
        earlier.tests[0].path === "previous.test.js" &&
        earlier.tests[0].seq === previousTest?.seq &&
        earlier.tests[0].exitCode === 0,
      "prior_receipt",
    );
    await dropdown(version(), b.id);
    await wait(
      "prior_again",
      () => version()?.value === b.id && button("总结所选轮次"),
    );
    button("总结所选轮次").click();
    await wait(
      "prior_dedup",
      () =>
        snapshots.length === 2 &&
        version()?.value === earlier.id &&
        button("总结所选轮次"),
    );
    check(
      snapshots.every(
        (s) =>
          s.basis === earlier.basis &&
          s.id === earlier.id &&
          s.createdAt === earlier.createdAt,
      ) &&
        of("diagram.created").length === 4 &&
        of("turn.started").length === 2 &&
        commands.filter((c) => c?.type === "turn.send").length === 2 &&
        commands.filter((c) => c?.type === "diagram.generate").length === 5 &&
        one("textarea").value === draft &&
        all(".thread-item").length === 1,
      "prior_scope",
    );
    one(".activity-drawer-close").click();
    await wait("prior_closed", () => !one(".activity-drawer.is-open"));
    phase = "attempt_navigation";
    const before = commands.length;
    const { verifyRetryNavigation } =
      await import("/test/workflow-retry-window.ts");
    await verifyRetryNavigation();
    check(commands.length === before, "attempt_panel_dispatch");
    phase = "instance_navigation";
    const { verifyInstanceNavigation } =
      await import("/test/instance-navigation-window.ts");
    verifyInstanceNavigation();
    check(commands.length === before, "instance_panel_dispatch");
    phase = "assignment_revision";
    const { verifyAssignment } = await import("/test/assignment-window.ts");
    await verifyAssignment(async () => {
      await frame();
      await frame();
    });
    check(commands.length === before, "assignment_panel_dispatch");
    phase = "generation_selection";
    const { verifyDiagramGeneration } =
      await import("/test/diagram-generation-window.ts");
    await verifyDiagramGeneration(a, b, c, wait);
    check(commands.length === before, "generation_panel_dispatch");
    phase = "source_close";
    const { verifySourceClose } = await import("/test/source-close-window.ts");
    await verifySourceClose(b, c, comparison, wait);
    check(commands.length === before, "close_panel_dispatch");
    phase = "export_fallback";
    const { verifyDiagramFallback } =
      await import("/test/diagram-fallback-window.ts");
    await verifyDiagramFallback(b, wait);
    check(commands.length === before, "fallback_panel_dispatch");
    location.hash = "passed";
  } catch (e) {
    location.hash =
      "failed:" +
      (e instanceof Error && /^[a-z_]{1,85}$/.test(e.message)
        ? e.message
        : "diagram_window_" + phase);
  } finally {
    WebSocket.prototype.send = send;
    if (app) app.socket.onmessage = app.original;
  }
})();
