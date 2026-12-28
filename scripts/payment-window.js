// Debug-only F2. Use the live controls and observe unmodified app traffic.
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
  const send = WebSocket.prototype.send;
  const leg = window.__coraxPaymentLeg;
  const resumed = leg === "after";
  const prior = resumed ? 1 : 0;
  const check = (ok, reason) => {
    if (!ok) throw new Error(reason);
  };
  // This probe tests DOM state, not paint latency. Recheck on the commit or
  // native acknowledgement itself; a covered WebView can throttle both timers
  // and frame callbacks. Keep a bounded poll for non-DOM predicates.
  const change = () =>
    new Promise((resolve) => {
      const observer = new MutationObserver(done);
      const timer = setTimeout(done, 100);
      const animation = requestAnimationFrame(done);
      function done() {
        observer.disconnect();
        removeEventListener("hashchange", done);
        clearTimeout(timer);
        cancelAnimationFrame(animation);
        resolve();
      }
      addEventListener("hashchange", done);
      observer.observe(document.documentElement, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
  const wait = async (name, condition, ms = 9000) => {
    checkpoint = name;
    const start = performance.now();
    while (!condition()) {
      check(performance.now() - start < ms, "timeout_" + name);
      await change();
    }
  };
  const stage = async (name) => {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  };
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
  const events = [],
    commands = [],
    results = new Map(),
    requests = new Map(),
    names = new Set();
  const of = (type) => events.filter((e) => e.type === type);
  const sent = (type) => commands.filter((c) => c?.type === type);
  const fields = "entry.mjs,service.mjs,store.mjs,notify.mjs";
  let checkpoint = "loading",
    app;
  async function submit(text, n) {
    edit(one("textarea:enabled"), text);
    const submitButton = () => one(".send-button[type=submit]:enabled");
    await wait(
      "submit",
      () => submitButton() && one("textarea").value === text,
    );
    submitButton().click();
    await wait("started", () => of("turn.started").length === n);
    check(
      sent("turn.send").length === n - prior &&
        sent("turn.send").at(-1).text === text,
      "unexpected_send",
    );
    const start = of("turn.started").at(-1);
    const cmd = sent("turn.send").at(-1);
    check(
      cmd.main === "codex" &&
        cmd.sessionId === start.sessionId &&
        cmd.selection?.id === (n === 1 ? "fixture" : "fixture-next") &&
        start.payload.model === cmd.selection.id &&
        start.payload.nativeThread === (resumed ? "payment-return" : "main") &&
        start.payload.source === "native" &&
        start.turnId === "payment-" + n,
      "native_binding",
    );
    if (n === 2) await stage("first");
    await wait(
      "completed",
      () => of("turn.completed").length === n && one("textarea:enabled"),
    );
  }
  async function snapshot(n) {
    await panel();
    edit(one(".implementation-panel > label input"), fields);
    await change();
    const pinned = n === 2;
    if (pinned) {
      const trigger = one(".diagram-basis .ui-select");
      const options = await dropdown(trigger);
      check(
        options.length === 3 &&
          options[0].value === "latest" &&
          options[1].textContent.includes("fixture-next") &&
          options[2].textContent.includes("fixture"),
        "native_turn_choices",
      );
      await dropdown(trigger, options[1].value);
    }
    const action = pinned ? "总结所选轮次" : "总结最近一次运行";
    await wait("generate", () => button(action));
    button(action).click();
    await wait(
      "snapshot",
      () =>
        of("diagram.created").length === n &&
        Number(version()?.dataset.optionCount) === n &&
        Number(version().dataset.selectedIndex) === n - 1 &&
        button("查看此行源码"),
    );
    const r = of("diagram.created").at(-1).payload;
    if (pinned) {
      const cmd = sent("diagram.generate").at(-1);
      const reply = () => results.get(requests.get("diagram.generate"));
      await wait("native_turn_receipt", () => reply()?.diagramSnapshot);
      const receipt = reply().diagramSnapshot;
      check(
        cmd.basis === of("turn.started")[1].turnId &&
          cmd.nativeRange.start === of("turn.started")[1].seq &&
          cmd.nativeRange.end === of("turn.completed")[1].seq &&
          receipt.id === r.id &&
          receipt.createdAt === r.createdAt &&
          receipt.basis === r.basis,
        "native_turn_range",
      );
    }
    const v2 = n === 2,
      code = v2 ? 0 : 1;
    check(
      r.id === version().value &&
        r.source === "native" &&
        r.basis === of("turn.started").at(-1).turnId &&
        r.files.map((f) => f.path).join() === fields &&
        !r.gaps.length &&
        !("coverage" in r),
      "basis",
    );
    const t = r.tests[0],
      receipt = of("activity.updated").find((e) => e.seq === t?.seq);
    check(
      r.tests.length === 1 &&
        t.exitCode === code &&
        t.path === "payment.test.mjs" &&
        receipt?.turnId === r.basis &&
        receipt.payload.exitCode === code,
      "test_receipt",
    );
    const { verifyPaymentReceipt, verifyPaymentTrace } =
      await import("/test/payment-drawing-window.ts");
    verifyPaymentReceipt(t.seq, code);
    await verifyPaymentTrace(n, wait);
    const links = () => all(".diagram-scroll path[marker-end]").length;
    check(
      pressed("UML 时序图") &&
        all('.diagram-scroll g > text[y="24"]').length === (v2 ? 14 : 13) &&
        links() === (v2 ? 23 : 20),
      "sequence",
    );
    if (v2) {
      const before = commands.length;
      const { verifyDiagramKeys } =
        await import("/test/diagram-keys-window.ts");
      await verifyDiagramKeys(wait);
      check(
        commands.length === before &&
          version()?.value === r.id &&
          pressed("UML 时序图"),
        "keyboard_dispatch",
      );
    }
    await save(r, "sequence", "UML 时序图");
    button("业务流程图").click();
    await wait(
      "flow",
      () =>
        pressed("业务流程图") &&
        all(".diagram-scroll svg rect").length === (v2 ? 23 : 20),
    );
    check(links() === (v2 ? 18 : 15), "flow_edges");
    const rows = all(".diagram-list button").map((b) => b.textContent);
    const offset = v2 ? 3 : 0;
    check(
      rows[6 + offset].includes("调用 credit · settle · service.mjs:5") &&
        rows[7 + offset].includes("等待 notify") &&
        rows[7 + offset].includes(`异常 → #${9 + offset}`) &&
        rows[8 + offset].includes("捕获 error") &&
        rows[9 + offset].includes("调用 queue"),
      "notify_failure",
    );
    if (v2)
      check(
        rows[6].includes("调用 seen") &&
          rows[7].includes(
            "条件 seen · settle · service.mjs:4 · 是 → #9 · 否 → #10",
          ) &&
          rows[8].includes("返回 settle") &&
          !rows[8].includes("→"),
        "guard",
      );
    else
      check(
        !r.actions.some((a) => a.file === 1 && a.to === "seen"),
        "unexpected_guard",
      );
    await save(r, "flow", "业务流程图");
    return r;
  }
  async function save(r, view, label) {
    const { verifyPaymentDrawing } =
      await import("/test/payment-drawing-window.ts");
    verifyPaymentDrawing(r, view);
    for (const format of ["Mermaid", "SVG"]) {
      const ext = format === "SVG" ? "svg" : "mmd";
      const action = "脱敏导出 · " + format;
      await wait("export_enabled", () => button(action));
      button(action).click();
      const receipt = () =>
        all(".implementation-panel small[role=status]").find((el) =>
          el.textContent.startsWith(`${label} · ${format} · `),
        );
      await wait("export_receipt", () => button(action) && receipt());
      const name = receipt().textContent.split(" · ").at(-1);
      const cmd = sent("diagram.export").at(-1);
      check(
        cmd.id === r.id &&
          cmd.view === view &&
          cmd.format === ext &&
          /^report-[a-f0-9-]{36}\.(svg|mmd)$/.test(name) &&
          name.endsWith("." + ext) &&
          !names.has(name),
        "export_identity",
      );
      names.add(name);
      location.hash = "export:" + name;
      await wait(
        "export_match",
        () => location.hash === "#ack-export-" + names.size,
      );
    }
  }
  async function select(n) {
    const query = n === 7 ? "service.mjs:5" : "service.mjs:4";
    edit(one(".diagram-canvas input[type=search]"), query);
    const row = () =>
      all(".diagram-list button").find(
        (b) =>
          b.textContent.startsWith(`#${n} · `) && b.textContent.includes(query),
      );
    await wait(
      "filter",
      () =>
        row() &&
        all(".diagram-list button").every((b) => b.textContent.includes(query)),
    );
    row().click();
    await wait(
      "pick",
      () =>
        row().getAttribute("aria-pressed") === "true" && button("查看此行源码"),
    );
  }
  async function source(needle) {
    button("查看此行源码").click();
    await wait(
      "source",
      () => output()?.includes(needle) && button("查看此行源码"),
    );
  }
  async function review(r, n, label) {
    button(label).click();
    await wait("opinion", () => pressed(label));
    const opinion = of("diagram.reviewed").at(-1).payload;
    check(
      opinion.id === r.id &&
        opinion.node === n - 1 &&
        opinion.decision === (n === 7 ? "missing" : "accepted"),
      "opinion_scope",
    );
  }
  async function replay(r, n, label) {
    await dropdown(version(), r.id);
    await wait(
      "switch",
      () =>
        version().value === r.id &&
        one(".implementation-panel > strong")?.textContent.includes(r.basis),
    );
    await select(n);
    check(
      pressed(label) && pressed("指出遗漏") !== pressed("认可此节点"),
      "opinion_replay",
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
        const { command, requestId } = JSON.parse(raw);
        commands.push(command);
        if (command) requests.set(command.type, requestId);
        if (!app && command) {
          app = { socket: this, original: this.onmessage };
          this.onmessage = function (m) {
            const msg = JSON.parse(m.data);
            if (msg.kind === "event") events.push(msg.event);
            if (msg.kind === "result") results.set(msg.requestId, msg);
            return app.original.call(this, m);
          };
        }
      }
      return send.call(this, raw);
    };
    await stage("ready");
    one(".startup-splash")?.click();
    await wait("workbench", () => !one(".startup-splash"));
    const { projectHistory } = await import("/test/project-history-window.ts");
    const { chooseModel } = projectHistory(wait, () => []);
    const { reopenPayment, verifyPaymentReplay, verifyPaymentDiff } =
      await import("/test/payment-resume-window.ts");
    let a;
    if (resumed) {
      await reopenPayment(wait);
      const page = verifyPaymentReplay(
        results.get(requests.get("session.open")),
        results.get(requests.get("session.replay")),
      );
      check(
        !events.length &&
          !sent("session.create").length &&
          !sent("turn.send").length,
        "payment_reopen",
      );
      events.push(...page);
      a = of("diagram.created")[0].payload;
      await panel();
      await wait("first_version", () => version()?.value === a.id);
      await select(7);
      check(pressed("指出遗漏") && !pressed("认可此节点"), "saved_review");
      await source("credit(id);");
    } else {
      await chooseModel("fixture");
      await submit("请核对支付回调的实现。", 1);
      a = await snapshot(1);
      await select(7);
      await source("credit(id);");
      await review(a, 7, "指出遗漏");
      if (leg === "before") {
        check(
          sent("session.create").length === 1 &&
            sent("turn.send").length === 1 &&
            names.size === 4 &&
            of("diagram.reviewed").length === 1 &&
            events.length === 10,
          "first_dispatch",
        );
        location.hash = "passed";
        return;
      }
    }
    const before = commands.length;
    button("在原对话中要求修订").click();
    const draft = `我在图中标记了这处遗漏。请核对实现并补上缺失的逻辑。 · 实现版本 ${a.createdAt} · ${a.id.slice(0, 12)} · service.mjs:5 · settle · ${a.files[1].digest.slice(0, 12)} · #7`;
    await wait(
      "draft",
      () =>
        one("textarea:enabled")?.value === draft &&
        !one(".activity-drawer.is-open"),
    );
    check(
      commands.length === before && sent("turn.send").length === 1 - prior,
      "draft_dispatched",
    );
    await chooseModel("fixture-next");
    check(
      one("textarea:enabled")?.value === draft &&
        !sent("agent.handoff").length &&
        sent("turn.send").length === 1 - prior,
      "selection_dispatched",
    );
    if (resumed) await stage("handoff");
    await submit(draft + "\n重复回调不能重复记账", 2);
    const b = await snapshot(2);
    check(
      b.id !== a.id &&
        b.files.every((f, i) => (i === 1) === (a.files[i].digest !== f.digest)),
      "file_change",
    );
    const details = all(".implementation-panel details").find(
      (d) => d.querySelector("summary")?.textContent === "与上一版比较",
    );
    details.querySelector("summary").click();
    await wait(
      "compare",
      () =>
        details.open &&
        details.innerText.includes("service.mjs:4") &&
        details.innerText.includes("seen"),
    );
    await select(8);
    const guard = "if (seen(id)) return 'duplicate';";
    await source(guard);
    button("与上一版比较文件源码").click();
    await verifyPaymentDiff(wait, resumed, a, b, guard, () => ({
      commands: sent("diagram.diff"),
      result: results.get(requests.get("diagram.diff")),
    }));
    await review(b, 8, "认可此节点");
    await stage("second");
    one(".activity-drawer-close").click();
    await wait("close", () => !one(".activity-drawer.is-open"));
    await panel();
    await wait(
      "reopen",
      () =>
        Number(version()?.dataset.optionCount) === 2 &&
        version().value === b.id,
    );
    await replay(a, 7, "指出遗漏");
    await source("文件版本已变化");
    await replay(b, 8, "认可此节点");
    await source(guard);
    check(
      all(".thread-item").length === 1 &&
        new Set(events.map((e) => e.sessionId)).size === 1 &&
        sent("session.create").length === 1 - prior &&
        sent("turn.send").length === 2 - prior &&
        !sent("agent.handoff").length &&
        of("turn.started").length === 2 &&
        of("turn.completed").length === 2 &&
        !of("run.fact").length &&
        !of("plan.revised").length &&
        of("diagram.reviewed").length === 2 &&
        of("diagram.created").length === 2 &&
        sent("diagram.export").length === 8 - prior * 4 &&
        names.size === 8 - prior * 4,
      "extra_dispatch",
    );
    one(".activity-drawer-close").click();
    await wait("close_before_backup", () => !one(".activity-drawer.is-open"));
    one(".sidebar-settings-button").click();
    const historyLink = () => one('.settings-section-link[href="#history"]');
    await wait("settings", historyLink);
    historyLink().click();
    await wait("backup_action", () => one("#history button:enabled"));
    one("#history button:enabled").click();
    await wait("backup_receipt", () =>
      /^backup-[a-f0-9-]{36}\.sqlite$/.test(
        one("#history [role=status]")?.textContent,
      ),
    );
    check(
      sent("history.backup").length === 1 &&
        sent("turn.send").length === 2 - prior,
      "backup_dispatch",
    );
    location.hash = "passed";
  } catch (e) {
    location.hash =
      "failed:" +
      (e instanceof Error && /^[a-z_]{1,85}$/.test(e.message)
        ? e.message
        : "payment_" + checkpoint);
  } finally {
    WebSocket.prototype.send = send;
    if (app) app.socket.onmessage = app.original;
  }
})();
