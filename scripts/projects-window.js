// Explicit desktop-smoke/projects only. Observe the application's own requests.
(async () => {
  const one = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const transcript = () =>
    all(".message-user .message-body, .message-assistant .message-body").map(
      (el) => el.textContent,
    );
  const activeProjectGroup = () => one('.project-group[data-active="true"]');
  const projectThreadRows = () => [
    ...(activeProjectGroup()?.querySelectorAll(".thread-item") ?? []),
  ];
  const ready = () =>
    one(".connection-state.is-ready") &&
    activeProjectGroup()?.querySelector(".project-row[title]");
  const path = () =>
    activeProjectGroup()?.querySelector(".project-row[title]")?.title;
  const sockets = new Map();
  const original = WebSocket.prototype.send;
  const instances = new Set();
  let phase = "start";
  const check = (ok, code) => {
    if (!ok) throw new Error(code);
  };
  async function wait(name, predicate, ms = 12000) {
    phase = name;
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start >= ms) {
        const flags = [
          ".corax-shell",
          ".connection-state.is-ready",
          ".connection-state.is-error",
          ".workspace-picker-button:enabled",
          ".project-row[title]",
          "textarea:enabled",
          ".error-banner",
          ".model-picker-button:enabled",
          ".stop-button",
          ".message-assistant",
          ".thread-item[aria-current]",
        ]
          .map((selector) => Number(!!one(selector)))
          .join("");
        throw new Error(
          `timeout_${name}_${flags}_${sockets.size}_${transcript().length}`,
        );
      }
      await new Promise((resolve) => {
        const observer = new MutationObserver(done);
        const timer = setTimeout(done, 40);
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
    await wait(name, () => location.hash === "#ack-" + name);
  }
  function observe(socket) {
    const requests = [];
    const events = [];
    const results = new Map();
    const receive = ({ data }) => {
      const frame = JSON.parse(data);
      if (frame.kind === "event") events.push(frame.event);
      if (frame.kind === "result") results.set(frame.requestId, frame);
    };
    socket.addEventListener("message", receive);
    const leg = {
      requests,
      events,
      results,
      of: (type) => events.filter((e) => e.type === type),
      cmds: (type) => requests.filter((r) => r.command.type === type),
      replies: (type) => leg.cmds(type).map((r) => results.get(r.requestId)),
      close: () => socket.removeEventListener("message", receive),
    };
    sockets.set(socket, leg);
    return leg;
  }
  function leg(n) {
    check(sockets.size === n, "socket_count");
    return [...sockets.values()].at(-1);
  }
  async function bootstrap() {
    const data = await (
      await fetch("/corax/bootstrap", {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      })
    ).json();
    check(
      data.port === 4310 &&
        data.protocolVersion === 1 &&
        /^dev-desktop-[a-f0-9-]{36}$/.test(data.instanceId) &&
        !instances.has(data.instanceId) &&
        /\/dev-window-probe-[a-f0-9-]{36}\/workspace$/.test(data.workspace) &&
        data.workspace === path(),
      "project_bootstrap",
    );
    instances.add(data.instanceId);
    return data.workspace;
  }
  function verifyChat(log, count) {
    const starts = log.of("turn.started");
    const ends = log.events.filter((e) =>
      /^turn\.(completed|failed|interrupted)$/.test(e.type),
    );
    check(
      log.cmds("session.create").length === 1 &&
        log.cmds("turn.send").length === count &&
        log.cmds("turn.interrupt").length === Number(count === 3) &&
        log.of("session.started").length === 1 &&
        log.of("message.created").length === count &&
        starts.length === count &&
        new Set(starts.map((e) => e.turnId)).size === count &&
        ends.length === count &&
        ends.every(
          (e, i) =>
            e.turnId === starts[i].turnId &&
            e.type === (i === 1 ? "turn.interrupted" : "turn.completed"),
        ) &&
        log.events.every(
          (e) =>
            e.threadId === starts[0].threadId &&
            e.sessionId === starts[0].sessionId &&
            !/^(plan|run|approval)\./.test(e.type),
        ) &&
        projectThreadRows().length === 1 &&
        all(".message-user").length === count &&
        all(".message-assistant").length === count,
      "chat_scope",
    );
    return starts[0];
  }
  function verifyChild(log, previous) {
    const rows = log.of("agent.observed");
    const root = previous ? "a-three" : "a-four";
    const child = previous ? "old-task" : "new-task";
    const parent = previous ? "project-a" : "project-a-return";
    const usage = rows[1]?.payload.usage;
    check(
      rows.length === 3 &&
        rows.every(
          (event) =>
            event.turnId === root &&
            event.payload.nativeThread === "reviewer" &&
            event.payload.nativeTurn === child,
        ) &&
        rows.map(({ payload: p }) => p.status ?? p.kind).join() ===
          "running,usage,completed" &&
        [rows[0], rows[2]].every(
          ({ payload: p }) => p.kind === "child" && p.parent === parent,
        ) &&
        usage?.input === (previous ? 17 : 63) &&
        usage.total === (previous ? 80 : 180) &&
        usage.window === 100,
      "project_observation_binding",
    );
  }
  async function first(marker, { chooseModel, ask }) {
    await chooseModel("fixture");
    await ask("CORAX_PROJECT_A_" + marker, "已记录项目标记。");
    const log = leg(1);
    check(
      log.cmds("turn.send")[0]?.command.selection?.id === "fixture",
      "first_model",
    );
    await ask("检查支付回调", "正在检查回调。", true);
    one(".stop-button").click();
    await wait(
      "stopping",
      () =>
        log.of("turn.interrupt_requested").length === 1 &&
        one(".stop-button:disabled"),
    );
    check(
      !log.of("turn.interrupted").length &&
        one(".workspace-picker-button:disabled") &&
        !one("textarea:enabled"),
      "early_switch",
    );
    await wait(
      "stopped",
      () =>
        log.of("turn.interrupted").length === 1 &&
        ready() &&
        one("textarea:enabled"),
    );
    await ask("重复回调不得重复记账", "已记录幂等约束 " + marker);
    return { log, head: verifyChat(log, 3), chat: transcript() };
  }
  async function switchProject(previous) {
    const openProject = all('.project-group[data-active="false"]').find(
      (group) => group.querySelector(".project-row[title]")?.title !== previous,
    );
    if (openProject) openProject.querySelector(".project-row").click();
    else one(".workspace-picker-button:enabled").click();
    await wait("switch", () => ready() && path() && path() !== previous);
    return bootstrap();
  }
  function canonical(value) {
    return JSON.stringify(value, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((key) => [key, v[key]]),
          )
        : v,
    );
  }
  function verifyReplay(log, a, n) {
    const opened = log.replies("session.open")[n - 1];
    const page = log.replies("session.replay")[n - 1];
    const { sessionId, threadId } = a.head;
    check(
      log.cmds("session.open").length === n &&
        opened?.ok &&
        opened.readOnly === false &&
        opened.continuation === "local" &&
        opened.sessionId === sessionId &&
        opened.threadId === threadId &&
        opened.openedSession?.id === sessionId &&
        opened.openedSession.threadId === threadId &&
        opened.openedSession.workspace === path(),
      "local_open",
    );
    check(
      log.cmds("session.replay").length === n &&
        log.cmds("session.replay")[n - 1].command.lastSeq === 0 &&
        page?.ok &&
        page.replayComplete &&
        page.sessionId === sessionId &&
        canonical(a.log.events.filter((e) => e.sessionId === sessionId)) ===
          canonical(page.events),
      "replay_mismatch",
    );
    check(
      log.events.length === 0 &&
        log.cmds("session.close").length === n - 1 &&
        !log.requests.some(({ command }) =>
          /^(turn\.|session\.(create|rebuild)|handoff\.|run\.|approval\.)/.test(
            command.type,
          ),
        ) &&
        canonical(transcript()) === canonical(a.chat) &&
        projectThreadRows().length === 5 &&
        !one('.thread-item[aria-current="page"]') &&
        one("#earlier-current-thread") &&
        one(".send-button[type=submit]:enabled"),
      "return_mutation",
    );
  }
  async function lookup(log, expected) {
    const field = one(".history-filter");
    const before = log.requests.length;
    const history = canonical(transcript());
    const draft = one("textarea").value;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(field, "重复回调");
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("search_available", () => one(".lookup-start:enabled"));
    check(log.cmds("session.search").length === 0, "premature_search");
    one(".lookup-start:enabled").click();
    await wait(
      "search_complete",
      () =>
        log.replies("session.search")[0]?.ok &&
        one(".message-lookup [role=status]") &&
        (expected
          ? one(".message-hit")
          : one(".message-lookup [role=status]").textContent ===
            "本项目中没有匹配的提问。"),
    );
    const { hits, workspace, nextBefore } =
      log.replies("session.search")[0].messageSearch;
    check(
      workspace === path() &&
        !nextBefore &&
        hits.length === Number(!!expected) &&
        all(".message-hit").length === hits.length &&
        log.requests
          .slice(before)
          .every((r) => r.command.type === "session.search") &&
        log.cmds("session.search").length === 1 &&
        canonical(transcript()) === history &&
        one("textarea").value === draft,
      "search_mutation",
    );
    if (expected) {
      const [hit] = hits;
      check(
        hit.id === expected.sessionId &&
          hit.threadId === expected.threadId &&
          hit.excerpt === "重复回调不得重复记账" &&
          one(".message-hit span").textContent === hit.excerpt,
        "search_identity",
      );
      one(".message-hit:enabled").click();
    } else one(".clear-thread-filter").click();
    await wait("lookup_closed", () => !field.value && !one(".message-lookup"));
  }
  async function reopen(log, a, draft, sidebar) {
    const restored = () =>
      ready() &&
      one("textarea:enabled")?.value === draft &&
      one(".send-button[type=submit]:enabled") &&
      canonical(transcript()) === canonical(a.chat);
    await wait("draft", restored);
    verifyReplay(log, a, 1);
    const head = log.replies("session.list")[0];
    check(
      log.cmds("session.list").length === 1 &&
        log.cmds("session.list")[0].command.page?.limit === 5 &&
        head?.sessions?.length === 5 &&
        new Set(head.sessions.map((s) => s.id)).size === 5 &&
        head.sessions.every((s) => s.id !== a.head.sessionId) &&
        head.nextSessionCursor?.id === head.sessions[4].id,
      "first_page",
    );
    await sidebar.findOldest(() => lookup(log, a.head));
    const previous = log.replies("session.list")[1];
    check(
      log.cmds("session.list").length === 2 &&
        canonical(log.cmds("session.list")[1].command.page) ===
          canonical({ limit: 20, before: head.nextSessionCursor }) &&
        previous?.sessions?.length === 1 &&
        !previous.nextSessionCursor &&
        previous.sessions[0].id === a.head.sessionId &&
        previous.sessions[0].threadId === a.head.threadId,
      "last_page",
    );
    const closed = log.replies("session.close")[0];
    const close = log.cmds("session.close")[0]?.command;
    check(
      closed?.ok &&
        close.sessionId === a.head.sessionId &&
        close.threadId === a.head.threadId &&
        closed.sessionId === close.sessionId &&
        closed.threadId === close.threadId &&
        !log.cmds("session.create").length &&
        !log.events.length &&
        projectThreadRows().length === 5,
      "close_scope",
    );
    await wait("reopened", restored);
    verifyReplay(log, a, 2);
    await sidebar.chooseModel("fixture-next");
    check(restored(), "model_draft");
    verifyReplay(log, a, 2);
  }
  async function switchBack(log, a, sidebar, question) {
    await sidebar.chooseModel("fixture");
    check(
      one("textarea:enabled")?.value === question &&
        log.cmds("turn.send").length === 1 &&
        log.replies("session.close").length === 2 &&
        log.replies("session.close")[1]?.sessionId === a.head.sessionId &&
        log.replies("session.open").length === 4 &&
        log.replies("session.open")[2]?.sessionId !== a.head.sessionId &&
        log.replies("session.open")[3]?.sessionId === a.head.sessionId &&
        log.replies("session.open")[3]?.continuation === "local" &&
        !log.cmds("session.create").length,
      "return_choice",
    );
    await stage("handoff");
  }
  async function followUp(log, a, sidebar, marker, returning = false) {
    const question = returning
      ? "上次答复给出的复核代号是什么？"
      : "项目标记和支付约束是什么？";
    const answer = returning
      ? "青松。"
      : `项目 ${marker}，重复回调不得重复记账。复核代号：青松。`;
    const title = one(".workspace-titlebar strong[title]")?.title;
    check(!!title, "missing_conversation_title");
    const previous = returning ? transcript() : a.chat;
    const count = returning ? 2 : 1;
    await sidebar.edit(question);
    if (returning) await switchBack(log, a, sidebar, question);
    one(".send-button[type=submit]:enabled").click();
    await wait(
      "follow_reply",
      () =>
        transcript().at(-1) === answer && ready() && one("textarea:enabled"),
    );
    await wait(
      "promoted",
      () =>
        one('.thread-item[aria-current="page"]') === projectThreadRows()[0] &&
        !one("#earlier-current-thread") &&
        projectThreadRows()[0]?.querySelector("strong")?.title === title &&
        log.replies("session.list").at(-1)?.sessions?.[0]?.id ===
          a.head.sessionId,
    );
    const command = log.cmds("turn.send").at(-1)?.command;
    const start = log.of("turn.started").at(-1);
    check(
      log.cmds("turn.send").length === count &&
        command.text === question &&
        command.sessionId === a.head.sessionId &&
        command.main === "codex" &&
        command.selection?.id === (returning ? "fixture" : "fixture-next") &&
        start.payload.model === command.selection.id &&
        start.turnId === (returning ? "a-five" : "a-four") &&
        !log.cmds("session.create").length &&
        !log.of("session.started").length &&
        log.of("message.created").length === count &&
        log.of("turn.started").length === count &&
        !a.log.of("turn.started").some((e) => e.turnId === start.turnId) &&
        log.of("turn.completed").length === count &&
        log.of("turn.completed").at(-1).turnId === start.turnId &&
        log.events.every(
          (e) =>
            e.sessionId === a.head.sessionId &&
            e.threadId === a.head.threadId &&
            !/^(plan|run|approval)\.|^turn\.(failed|interrupted)$/.test(e.type),
        ) &&
        projectThreadRows().length === 5 &&
        canonical(transcript()) === canonical([...previous, question, answer]),
      returning ? "fifth_turn" : "fourth_turn",
    );
  }
  try {
    location.hash = "ack-loading";
    await wait(
      "ready",
      () => ready() && path() && one("textarea:enabled"),
      25000,
    );
    const root = await bootstrap();
    check(!one(".thread-item") && !transcript().length, "first_not_empty");
    const markerA = crypto.randomUUID(),
      markerB = crypto.randomUUID();
    const draft = "未发送 " + crypto.randomUUID();
    check(markerA !== markerB, "markers");
    WebSocket.prototype.send = function (raw) {
      if (this.url === "ws://127.0.0.1:4310/ws" && typeof raw === "string") {
        const request = JSON.parse(raw);
        if (request.command)
          (sockets.get(this) ?? observe(this)).requests.push(request);
      }
      return original.call(this, raw);
    };
    await stage("ready");
    const { verifyProjectMonitor } =
      await import("/test/project-monitor-window.ts");
    const { projectHistory } = await import("/test/project-history-window.ts");
    const sidebar = projectHistory(wait, transcript);
    const a = await first(markerA, sidebar);
    verifyChild(a.log, true);
    await verifyProjectMonitor(wait, "first");
    await sidebar.edit(draft);
    await sidebar.populate();
    await wait(
      "side_draft",
      () =>
        one("textarea:enabled")?.value === draft &&
        canonical(transcript()) === canonical(a.chat),
    );
    check(
      a.log.cmds("session.create").length === 6 &&
        new Set(a.log.of("session.started").map((e) => e.sessionId)).size ===
          6 &&
        a.log.cmds("turn.send").length === 8 &&
        a.log.cmds("session.open").length === 1 &&
        a.log.replies("session.open")[0]?.sessionId === a.head.sessionId,
      "side_sessions",
    );
    await stage("first");
    const second = await switchProject(root);
    const b = leg(2);
    check(
      second !== root &&
        !projectThreadRows().length &&
        all('.project-group[data-active="false"] .thread-item').length > 0 &&
        one("textarea:enabled")?.value === "" &&
        !transcript().length &&
        b.replies("session.list")[0]?.sessions?.length === 0,
      "second_not_empty",
    );
    await sidebar.ask("CORAX_PROJECT_B_" + markerB, "独立项目 " + markerB);
    const other = verifyChat(b, 1);
    check(!b.of("agent.observed").length, "second_child_leak");
    await verifyProjectMonitor(wait, "second");
    check(
      other.sessionId !== a.head.sessionId &&
        other.threadId !== a.head.threadId &&
        !canonical([b.requests, b.events, transcript()]).includes(markerA),
      "mixed_projects",
    );
    await lookup(b);
    await stage("second");
    check((await switchProject(second)) === root, "wrong_return");
    const bPreview = all(
      '.project-group[data-active="false"] .thread-item',
    ).find((row) => row.querySelector("strong")?.title.includes(markerB));
    check(!!bPreview, "inactive_project_history_preview");
    bPreview.click();
    await wait(
      "open_inactive_project_history",
      () =>
        path() === second &&
        projectThreadRows().some(
          (row) =>
            row.getAttribute("aria-current") === "page" &&
            row.querySelector("strong")?.title.includes(markerB),
        ) &&
        canonical(transcript()) ===
          canonical(["CORAX_PROJECT_B_" + markerB, "独立项目 " + markerB]),
    );
    const aProject = all('.project-group[data-active="false"]').find(
      (group) => group.querySelector(".project-row[title]")?.title === root,
    );
    check(!!aProject, "return_project_group");
    aProject.querySelector(".project-row").click();
    await wait("return_project_active", () => path() === root && ready());
    const back = leg(3);
    await reopen(back, a, draft, sidebar);
    await verifyProjectMonitor(wait, "reopened");
    verifyReplay(back, a, 2);
    await stage("restart");
    await followUp(back, a, sidebar, markerA);
    verifyChild(back, false);
    await verifyProjectMonitor(wait, "continued");
    await sidebar.returnToLatest();
    await followUp(back, a, sidebar, markerA, true);
    check(
      sockets.size === 3 &&
        [...sockets.values()].every((l) =>
          l.requests.every(
            ({ command }) =>
              !/^(history|approval|handoff|run)\.|^agent\.handoff$/.test(
                command.type,
              ) &&
              (!/^(session\.(open|replay|create|close)|turn\.send)$/.test(
                command.type,
              ) ||
                command.historySource === "corax"),
          ),
        ),
      "history_source",
    );
    check(
      !canonical([
        a.log.events,
        back.requests,
        back.events,
        [...back.results.values()],
        transcript(),
      ]).includes(markerB) &&
        [...sockets.values()].every(
          (l) =>
            !canonical([
              l.requests,
              l.events,
              [...l.results.values()],
            ]).includes(draft),
        ),
      "draft_leak",
    );
    location.hash = "passed";
  } catch (error) {
    const code = /^[a-z0-9_]{1,90}$/.test(error?.message ?? "")
      ? error.message
      : "failed_" + phase;
    location.hash = "failed:" + code;
  } finally {
    WebSocket.prototype.send = original;
    for (const log of sockets.values()) log.close();
  }
})();
