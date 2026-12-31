// Embedded only by the isolated debug smoke. One fixed synthetic conversation.
(async () => {
  const one = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  // Sample immediately on DOM or observer events, including when WebKit pauses frames.
  const updates = new EventTarget();
  const frame = () =>
    new Promise((resolve) => {
      const changes = new MutationObserver(done);
      const timer = setTimeout(done, 100);
      function done() {
        changes.disconnect();
        updates.removeEventListener("change", done);
        clearTimeout(timer);
        resolve();
      }
      changes.observe(document.documentElement, {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
      });
      updates.addEventListener("change", done);
    });
  const url = "ws://127.0.0.1:4310/ws";
  const send = WebSocket.prototype.send;
  let observer,
    replayPages,
    phase = "start",
    app,
    dropped,
    repaired,
    releaseRepair,
    invalid,
    disconnected;
  let sendId, sendProblem;
  let forks = 0;
  let sends = 0,
    nativeHistory = 0,
    creates = 0,
    repairs = 0,
    recovering = false,
    refusedSend = false,
    refusedOpen = false,
    reopened = 0;
  const events = [];
  const of = (type) => events.filter((e) => e.type === type);
  const text = () => one(".message-assistant .message-body")?.textContent;
  const check = (condition, reason) => {
    if (!condition) throw new Error(reason);
  };
  async function wait(name, predicate, ms = 8000) {
    phase = name;
    const start = performance.now();
    while (!predicate()) {
      check(performance.now() - start < ms, "timeout_" + name);
      await frame();
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  }
  function keydown(target, key, mode, modifiers = {}) {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      isComposing: mode === "composing",
      ...modifiers,
    });
    if (mode === "legacy")
      Object.defineProperty(event, "keyCode", { value: 229 });
    if (mode === "composing") check(event.isComposing, "ime_event_missing");
    target.dispatchEvent(event);
    return event;
  }
  try {
    location.hash = "ack-loading";
    await wait(
      "ready",
      () => one(".connection-state.is-ready") && one("textarea:enabled"),
      25000,
    );
    phase = "bootstrap";
    const data = await (
      await fetch("/corax/bootstrap", {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      })
    ).json();
    check(
      data.port === 4310 &&
        data.protocolVersion === 1 &&
        /^[a-f0-9]{48}$/.test(data.token) &&
        /\/dev-window-probe-[a-f0-9-]{36}\/workspace$/.test(data.workspace),
      "bootstrap",
    );
    observer = new WebSocket(url, ["corax.v1", "corax.auth." + data.token]);
    let ready = false;
    let measuringLayout = false;
    let extraCommands = 0;
    let unexpectedKind;
    observer.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.kind === "ready") ready = true;
      if (msg.kind === "event") events.push(msg.event);
      updates.dispatchEvent(new Event("change"));
    };
    await wait("observer", () => ready);
    const { watchReplayPages } = await import("/test/replay-pages-window.ts");
    replayPages = watchReplayPages();
    await stage("ready");
    one(".startup-splash")?.click();
    await wait("workbench", () => !one(".startup-splash"));
    WebSocket.prototype.send = function (raw) {
      if (this.url !== url || this === observer || typeof raw !== "string")
        return send.call(this, raw);
      const request = JSON.parse(raw);
      const cmd = request.command;
      if (cmd?.type === "desk.action" && cmd.request.kind === "fork") forks++;
      if (cmd?.type?.startsWith("history.")) nativeHistory++;
      // Large-layout types into the real composer. Only allow metadata for
      // this binding, and only a draft matching the visible input.
      if (
        measuringLayout &&
        cmd?.type === "desk.action" &&
        dropped &&
        cmd.request.group === dropped.sessionId &&
        cmd.request.thread === dropped.threadId &&
        (cmd.request.kind === "reading" ||
          (cmd.request.kind === "draft" &&
            cmd.request.text === one(".composer-surface textarea")?.value))
      )
        return send.call(this, raw);
      if (measuringLayout && cmd) {
        unexpectedKind ??= String(
          cmd.type === "desk.action" ? cmd.request.kind : cmd.type,
        )
          .toLowerCase()
          .replace(/[^a-z]/g, "_");
        extraCommands++;
        return;
      }
      if (sends === 3 && cmd?.sessionId === dropped?.sessionId && dropped) {
        let code;
        if (cmd.type === "turn.send" && !refusedSend) {
          refusedSend = true;
          code = "session_not_found";
        } else if (cmd.type === "session.open" && refusedSend) {
          if (refusedOpen) reopened++;
          else {
            refusedOpen = true;
            code = "session_scope_unverified";
          }
        }
        if (code) {
          const data = JSON.stringify({
            version: 1,
            kind: "result",
            ok: false,
            requestId: request.requestId,
            error: { code, message: "fixture" },
          });
          queueMicrotask(() =>
            this.onmessage(new MessageEvent("message", { data })),
          );
          return;
        }
      }
      if (cmd?.type === "session.create") {
        creates++;
        app = { socket: this };
        const original = this.onmessage;
        this.onmessage = function (message) {
          const msg = JSON.parse(message.data);
          if (msg.kind === "result" && msg.requestId === sendId)
            sendProblem = msg.error?.code || "received";
          const e = msg.event;
          if (
            msg.kind === "event" &&
            e.type === "message.delta" &&
            e.payload.delta === "BRAVO。" &&
            !dropped
          ) {
            dropped = e;
            return;
          }
          if (
            msg.kind === "result" &&
            msg.requestId === repaired &&
            msg.events?.some((x) => x.eventId === dropped?.eventId)
          )
            recovering = true;
          return original.call(this, message);
        };
      }
      if (cmd?.type === "turn.send") {
        sends++;
        sendId = request.requestId;
      }
      if (
        cmd?.type === "session.replay" &&
        dropped &&
        cmd.sessionId === dropped.sessionId
      ) {
        if (reopened) {
          replayPages.observe(this, request.requestId, cmd.lastSeq);
        } else if (
          this === app.socket &&
          cmd.lastSeq === dropped.previousSessionSeq
        ) {
          repairs++;
          repaired = request.requestId;
          // Hold this one outgoing repair, not the server's reply. The app
          // must show stale observations while the connection is still ready.
          releaseRepair = () => send.call(this, raw);
          return;
        } else if (
          disconnected &&
          !invalid &&
          this !== app.socket &&
          cmd.lastSeq > 0
        ) {
          invalid = true;
          cmd.lastSeq = Number.MAX_SAFE_INTEGER;
          return send.call(this, JSON.stringify(request));
        }
      }
      return send.call(this, raw);
    };
    const box = one("textarea:enabled");
    await wait(
      "composer_ready",
      () =>
        one(".permission-control .composer-mode") &&
        one(".model-picker-button"),
    );
    check(
      !one(".native-plan-trigger, .plan-trigger, .command-trigger"),
      "composer_command_buttons_removed",
    );
    async function verifyProfile(online) {
      const trigger = one(".permission-control .composer-mode");
      trigger.focus();
      trigger.click();
      await wait("capability_open", () =>
        one('.permission-menu[role="dialog"][aria-label]'),
      );
      const menu = one(".permission-menu");
      const choices = menu.querySelectorAll(".permission-choices button");
      check(
        !menu.querySelector(".native-capabilities") &&
          !menu.textContent.includes("0.177.4"),
        "permission_footer",
      );
      if (online) {
        const selected = menu.querySelector('button[aria-pressed="true"]');
        check(
          choices.length === 4 &&
            selected?.dataset.mode === trigger.dataset.permission &&
            selected.querySelector("svg") &&
            [...choices].every(
              (row) => row.querySelector("strong") && row.querySelector("span"),
            ),
          "permission_choices",
        );
      } else {
        check(
          !choices.length &&
            menu
              .querySelector('[role="status"]')
              ?.textContent.includes("无法核实"),
          "capability_stale",
        );
      }
      menu.focus();
      if (online) {
        for (const mode of ["composing", "legacy"]) {
          keydown(menu, "Escape", mode);
          await frame();
          check(
            menu.isConnected && document.activeElement === menu,
            "ime_permission_closed",
          );
        }
      }
      menu.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await wait(
        "capability_closed",
        () => !one(".permission-menu") && document.activeElement === trigger,
      );
    }
    const picker = one(".model-picker-button:enabled");
    check(picker, "ime_picker_missing");
    picker.focus();
    picker.click();
    await wait("ime_models", () => one(".model-picker-search"));
    const modelSearch = one(".model-picker-search");
    modelSearch.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(modelSearch, "模型");
    modelSearch.dispatchEvent(new Event("input", { bubbles: true }));
    for (const mode of ["composing", "legacy"]) {
      const confirm = keydown(modelSearch, "Enter", mode);
      check(
        !confirm.defaultPrevented && modelSearch.form === null,
        "ime_model_submit",
      );
      keydown(modelSearch, "Escape", mode);
      await frame();
      check(
        modelSearch.value === "模型" &&
          document.activeElement === modelSearch &&
          !creates &&
          !sends,
        "ime_model_closed",
      );
    }
    keydown(modelSearch, "Escape");
    await wait(
      "ime_model_back",
      () => !one(".model-picker-search") && document.activeElement === picker,
    );
    await verifyProfile(true);
    const { verifyCommandMenu } = await import("/test/command-menu-window.ts");
    await verifyCommandMenu(wait, box, keydown);
    const { verifyRunStop } = await import("/test/run-stop-window.ts");
    await verifyRunStop(wait);
    check(!creates && !sends, "menu_dispatched");
    for (const value of ["/resume", "/compact"]) {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(box, value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(
        "unsupported",
        () =>
          one(".send-button:disabled") &&
          one(".composer-routing")?.textContent.includes("不支持"),
      );
      check(!creates && !sends, "unsupported_sent");
    }
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(box, "");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("ordinary_mode", () => !one(".composer-routing"));
    await wait("tree_entry", () =>
      one('.checkout-button[aria-label="选择执行目录"]:enabled'),
    );
    one('.checkout-button[aria-label="选择执行目录"]').click();
    await wait(
      "tree_current",
      () =>
        one("dialog.tree-picker .tree-current:enabled") &&
        (one(".tree-picker [role=alert]") || one(".tree-picker input")),
    );
    one("dialog.tree-picker .tree-current").click();
    await wait(
      "tree_stay",
      () => !one("dialog.tree-picker") && box.isConnected,
    );
    check(!sends && !creates && !nativeHistory, "tree_extra_dispatch");
    check(
      !one(".native-plan-trigger, .plan-trigger, .command-trigger"),
      "composer_command_buttons_removed",
    );
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(box, "/plan");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "plan_empty",
      () => box.value === "/plan" && one(".send-button:disabled"),
    );
    check(
      !creates &&
        !sends &&
        one(".composer-routing")?.textContent.includes("只读") &&
        one(".permission-control .composer-mode")?.title.includes("不能修改"),
      "bare_plan",
    );
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(box, "CORAX_RECOVER_F1");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("submit", () => one(".send-button[type=submit]:enabled"));
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(box, "/plan CORAX_RECOVER_F1");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("plan_task", () => one(".send-button[type=submit]:enabled"));
    const storage = () => one(".native-history:not(.main-agent) > span[title]");
    const local = () =>
      storage()?.textContent === "Corax 本地对话" &&
      storage().title ===
        "对话保存在本机 ~/.corax 中。续聊使用本组历史和当前所选模型。" &&
      !one(".native-storage, .native-current") &&
      !nativeHistory;
    check(!storage() && !one(".native-storage"), "storage_before_create");
    one(".send-button").click();
    await wait("create", () => creates === 1);
    await wait("sent", () => sends === 1);
    one(".panel-toggle").click();
    await wait("gap_menu_picker", () => one(".desk-picker")?.offsetWidth);
    if (one(".desk-picker").getAttribute("aria-expanded") === "false")
      one(".desk-picker").click();
    await wait("gap_menu", () => one(".surface-options")?.offsetWidth);
    one('.surface-options button[data-panel="agents"]').click();
    await wait("gap_live", () => {
      if (sendProblem && sendProblem !== "received")
        throw Error("send_" + sendProblem);
      return one(".instance-entry small")?.textContent.startsWith("运行中");
    });
    await wait("delta", () => of("message.delta").length >= 2);
    await wait("dropped", () => dropped);
    await wait("repair", () => repairs === 1);
    await wait(
      "gap_stale",
      () =>
        one('.observation-sync[role="status"]')?.textContent.includes(
          "正在补齐",
        ) && one(".usage-inspector p")?.textContent.includes("读数可能过期"),
    );
    check(
      app.socket.readyState === WebSocket.OPEN &&
        one(".connection-state.is-working") &&
        !one(".header-reconnect") &&
        !one(".context-alert-count, .usage-inspector meter") &&
        !recovering &&
        text() === "ALPHA。",
      "gap_visibility",
    );
    releaseRepair();
    releaseRepair = undefined;
    await wait("recovered", () => recovering);
    await wait("gap", () => {
      const visible = text();
      check(!visible?.includes("DELTA"), "missed_repair_window");
      return visible === "ALPHA。BRAVO。CHARLIE。";
    });
    check(repairs === 1 && of("turn.completed").length === 0, "repair_count");
    await wait(
      "gap_current",
      () =>
        !one(".observation-sync") &&
        one(".instance-entry small")?.textContent.startsWith("运行中"),
    );
    one(".panel-toggle").click();
    await wait("gap_closed", () => !one(".activity-drawer.is-open"));
    check(local(), "created_storage");
    await wait(
      "first_question_title",
      () =>
        one(".thread-item strong")?.textContent === "CORAX_RECOVER_F1" &&
        one(".workspace-breadcrumb strong")?.title === "CORAX_RECOVER_F1",
    );
    await stage("first");
    app.socket.close(1000, "fixture");
    await wait(
      "disconnect",
      () =>
        one(".header-reconnect") && app.socket.readyState === WebSocket.CLOSED,
    );
    disconnected = true;
    check(!of("turn.completed").length, "early_terminal");
    await verifyProfile(false);
    await wait("background", () => of("turn.completed").length === 1);
    check(text() === "ALPHA。BRAVO。CHARLIE。", "disconnected_changed");
    await stage("second");
    one(".header-reconnect").click();
    await wait(
      "incomplete",
      () =>
        invalid &&
        one(".header-reconnect") &&
        one(".error-banner")?.textContent.includes("会话记录未能完整恢复"),
    );
    check(
      !one(".send-button:enabled") && text() === "ALPHA。BRAVO。CHARLIE。",
      "unsafe_cursor",
    );
    await stage("restart");
    one(".header-reconnect").click();
    await wait(
      "restored",
      () =>
        one(".connection-state.is-ready") &&
        !one(".error-banner") &&
        text() === "ALPHA。BRAVO。CHARLIE。DELTA。ECHO",
    );
    await frame();
    await wait(
      "profile_restored",
      () =>
        one(".permission-control .composer-mode") &&
        one(".model-picker-button"),
    );
    check(local(), "restored_storage");
    await verifyProfile(true);
    check(
      !one(".native-plan-trigger, .plan-trigger") &&
        !one(".plan-sheet") &&
        of("message.created")[0]?.payload.text === "/plan CORAX_RECOVER_F1" &&
        of("turn.started")[0]?.payload.nativeMode === "plan",
      "plan_restore",
    );
    check(
      sends === 1 &&
        creates === 1 &&
        repairs === 1 &&
        all(".message-user").length === 1 &&
        all(".message-assistant").length === 1 &&
        all(".thread-item").length === 1 &&
        one("textarea:enabled"),
      "duplicate_ui",
    );
    check(
      of("session.started").length === 1 &&
        of("turn.started").length === 1 &&
        of("turn.completed").length === 1 &&
        of("message.delta").length === 5 &&
        events.every(
          (e) =>
            e.sessionId === dropped.sessionId &&
            e.threadId === dropped.threadId,
        ),
      "duplicate_stream",
    );
    async function followUp(value) {
      const field = one("textarea:enabled");
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
      await wait("next_submit", () => one(".send-button[type=submit]:enabled"));
      one(".send-button[type=submit]").click();
    }
    async function choosePermission(mode) {
      one(".permission-control .composer-mode").click();
      const choice = `.permission-choices button[data-mode="${mode}"]:enabled`;
      await wait("permission_menu", () => one(choice));
      check(all(".permission-choices button").length === 4, "permission_count");
      one(choice).click();
      await wait(
        "permission_changed",
        () =>
          !one(".permission-menu") &&
          one(".composer-mode")?.dataset.permission === mode,
      );
    }
    await choosePermission("auto-accept-edits");
    await followUp("CORAX_STOP_F1");
    await wait(
      "second_stream",
      () =>
        one(".stop-button:enabled") &&
        all(".message-assistant .message-body").at(-1)?.textContent ===
          "正在处理回调。",
    );
    check(
      one("textarea:enabled") && !one(".send-button[type=submit]:enabled"),
      "running_draft",
    );
    const runningBox = one(".composer-surface textarea:enabled");
    const writeDraft = (value) => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(runningBox, value);
      runningBox.dispatchEvent(new Event("input", { bubbles: true }));
    };
    writeDraft("CORAX_DRAFT_ONLY");
    await wait("queue_button", () =>
      one(".composer-icon-button[type=submit]:enabled"),
    );
    one(".composer-icon-button[type=submit]").click();
    await wait(
      "draft_queued",
      () => one(".outbox-row") && !runningBox.value && sends === 2,
    );
    writeDraft("CORAX_NEXT_DRAFT");
    keydown(document, "p", "plain", { metaKey: true, shiftKey: true });
    await wait("stop_menu", () => one(".corax-commands .command-stop:enabled"));
    check(
      !one(".corax-commands .command-groups button:enabled") &&
        !one(".send-button[type=submit]:enabled"),
      "busy_menu_send",
    );
    one(".corax-commands .command-stop").click();
    await wait(
      "stop_request",
      () =>
        of("turn.interrupt_requested").length === 1 &&
        one(".stop-button:disabled")?.textContent.includes("等待 Codex 停止"),
    );
    check(
      !of("turn.interrupted").length &&
        !one(".send-button[type=submit]:enabled") &&
        !one(".connection-state.is-ready"),
      "premature_stop",
    );
    check(
      !one(".corax-commands") && sends === 2 && creates === 1,
      "stop_menu_duplicate",
    );
    await wait(
      "stopped",
      () =>
        of("turn.interrupted").length === 1 &&
        one("textarea:enabled") &&
        one(".connection-state.is-ready"),
    );
    check(
      one(".outbox-row") &&
        runningBox.value === "CORAX_NEXT_DRAFT" &&
        sends === 2,
      "stop_lost_queue",
    );
    one(".outbox-row button:last-child").click();
    await wait("queue_cleared", () => !one(".composer-outbox"));
    await choosePermission("approval-required");
    await followUp("重复回调不得重复记账");
    await wait(
      "third_done",
      () =>
        of("turn.completed").length === 2 &&
        one(".connection-state.is-ready") &&
        all(".message-assistant .message-body").at(-1)?.textContent ===
          "已记录幂等约束。",
    );
    const starts = of("turn.started");
    const ends = events.filter((e) =>
      ["turn.completed", "turn.failed", "turn.interrupted"].includes(e.type),
    );
    check(
      creates === 1 &&
        sends === 3 &&
        of("session.started").length === 1 &&
        of("message.created").length === 3 &&
        starts.length === 3 &&
        starts.map((e) => e.payload.chatPermission).join() ===
          "read-only,auto-accept-edits,approval-required" &&
        starts.slice(1).every((e) => e.payload.nativeMode === undefined) &&
        !events.some((e) => /^(plan|run|approval)\./.test(e.type)) &&
        new Set(starts.map((e) => e.turnId)).size === 3 &&
        ends.length === 3 &&
        ends.every(
          (e, i) =>
            e.turnId === starts[i].turnId &&
            e.type === (i === 1 ? "turn.interrupted" : "turn.completed"),
        ) &&
        events.every(
          (e) =>
            e.sessionId === dropped.sessionId &&
            e.threadId === dropped.threadId,
        ) &&
        all(".thread-item").length === 1 &&
        all(".message-user").length === 3 &&
        all(".message-assistant").length === 3,
      "three_turns",
    );
    const transcript = () =>
      all(".message-user .message-body, .message-assistant .message-body").map(
        (el) => el.textContent,
      );
    const summaries = () => ({
      clocks: all(".conversation-turn-work").map((row) => [
        row.dataset.status,
        row.querySelector(".conversation-turn-work-summary")?.textContent,
      ]),
      ended: all(".message-assistant .answer-meta time").map(
        (el) => el.dateTime,
      ),
    });
    const snapshot = summaries();
    check(
      snapshot.clocks.map(([status]) => status).join() ===
        "completed,interrupted,completed" &&
        snapshot.clocks.every(([, label]) => /\d/.test(label)) &&
        snapshot.ended.length === 3 &&
        snapshot.ended.every((time, i) => time === ends[i].occurredAt),
      "answer_summary",
    );
    const beforeReopen = transcript();
    const originalClipboard = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );
    const writes = [];
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          async writeText(value) {
            if (writes.length === 3) throw Error("denied");
            writes.push(value);
          },
        },
      });
      const messages = all(".message-user, .message-assistant");
      for (const index of [0, 1, 3, 5]) {
        const buttons = messages[index].querySelectorAll(
          '.message-footer button[aria-label="复制消息"]',
        );
        check(buttons.length === 1, "single_copy");
        buttons[0].click();
        if (index === 5) {
          await wait("copy_denied", () =>
            messages[index].querySelector(".copy-error[role=status]"),
          );
          check(
            !messages[index].querySelector('button[aria-label="已复制"]'),
            "false_success",
          );
        } else {
          await wait(
            "copy_success",
            () => buttons[0].getAttribute("aria-label") === "已复制",
          );
          check(writes.at(-1) === beforeReopen[index], "copy_source");
        }
      }
      check(
        !one("textarea:enabled").value && sends === 3,
        "copy_changed_draft",
      );
    } finally {
      if (originalClipboard)
        Object.defineProperty(navigator, "clipboard", originalClipboard);
      else delete navigator.clipboard;
    }
    const draft = "保留草稿";
    const composer = one("textarea:enabled");
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(composer, draft);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("monitor_draft", () => one(".send-button[type=submit]:enabled"));
    await wait("draft_saved", () =>
      one('.thread-item[aria-current="page"] .session-draft'),
    );
    composer.focus();
    for (const mode of ["composing", "legacy"]) {
      keydown(composer, "Enter", mode);
      keydown(composer, "k", mode, { metaKey: true });
      keydown(composer, "f", mode, { ctrlKey: true });
      keydown(composer, ",", mode, { metaKey: true });
      await frame();
      check(
        !refusedSend &&
          !one(".conversation-search, dialog[open]") &&
          composer.value === draft &&
          document.activeElement === composer &&
          creates === 1 &&
          sends === 3 &&
          all(".message-user").length === 3,
        "ime_global_shortcut",
      );
    }
    keydown(composer, "k", "plain", { metaKey: true });
    await wait(
      "palette_open",
      () => one(".global-field input") === document.activeElement,
    );
    const findGlobal = one(".global-field input");
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(findGlobal, "CORAX_RECOVER_F1");
    findGlobal.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "palette_hits",
      () =>
        one('.global-match[data-group="myMessageMatches"]:enabled') &&
        one('.global-match[data-group="globalThreads"]'),
    );
    one('.global-match[data-group="myMessageMatches"]').click();
    await wait(
      "palette_located",
      () =>
        one(".message-user[data-located]")?.textContent.includes(
          "CORAX_RECOVER_F1",
        ) && one(".global-return:enabled"),
    );
    one(".global-return").click();
    await wait(
      "palette_return",
      () =>
        !one(".search-visit") &&
        !one("[data-located]") &&
        composer.value === draft,
    );
    composer.focus();
    keydown(composer, "k", "plain", { ctrlKey: true });
    await wait(
      "palette_second",
      () => one(".global-field input") === document.activeElement,
    );
    keydown(document.activeElement, "Escape", "plain", {});
    await wait(
      "palette_escape",
      () => !one(".global-palette") && document.activeElement === composer,
    );
    check(
      creates === 1 && sends === 3 && !nativeHistory,
      "palette_side_effect",
    );
    one(".sidebar-settings-button").click();
    await wait("monitor_preferences", () => one(".settings-search input"));
    const findPreference = async (term, id) => {
      const search = one(".settings-search input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(search, term);
      search.dispatchEvent(new Event("input", { bubbles: true }));
      const link = () => one(`a[href="#pref-${id}"]`);
      await wait("monitor_search", link);
      search.focus();
      for (const mode of ["composing", "legacy"]) {
        for (const key of ["ArrowDown", "ArrowUp", "Enter", "Escape"]) {
          keydown(search, key, mode);
          await frame();
          check(
            search.value === term &&
              link() &&
              document.activeElement === search &&
              one("dialog.settings-page[data-open]"),
            "ime_settings_navigation",
          );
        }
      }
      search.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
      await wait(
        "monitor_focus",
        () => document.activeElement === one(`#monitor #pref-${id} button`),
      );
    };
    const checks = () =>
      all('#monitor [role="switch"]')
        .map((e) => e.getAttribute("aria-checked"))
        .join();
    await findPreference("显示已结束的实例", "showEndedAgents");
    check(
      checks() === "false,true,true" && !one(".settings-page .scope-label"),
      "monitor_defaults",
    );
    for (const button of all('#monitor [role="switch"]')) button.click();
    await wait("monitor_updated", () => checks() === "true,false,false");
    const general = async (index, language) => {
      one('a[href="#general"]').click();
      await wait(
        "monitor_general",
        () => all("#general .language-option").length === 2,
      );
      all("#general .language-option")[index].click();
      await wait(
        "monitor_language",
        () => document.documentElement.lang === language,
      );
    };
    await general(1, "en-US");
    await findPreference("Show native child agents", "showNativeChildren");
    check(
      checks() === "true,false,false" &&
        document.activeElement.getAttribute("aria-label") ===
          "Show native child agents",
      "monitor_locale",
    );
    await general(0, "zh-CN");
    one(".settings-back-button").click();
    await wait("monitor_back", () => !one(".settings-page"));
    check(
      composer.value === draft && !one(".activity-drawer.is-open"),
      "monitor_draft_changed",
    );
    one(".panel-toggle").click();
    await wait("workflow_menu_picker", () => one(".desk-picker")?.offsetWidth);
    if (one(".desk-picker").getAttribute("aria-expanded") === "false")
      one(".desk-picker").click();
    await wait("workflow_menu", () => one(".surface-options")?.offsetWidth);
    one('.surface-options button[data-panel="workflow"]').click();
    await wait(
      "native_runs",
      () => all(".native-flow .native-run").length === 3,
    );
    const runs = all(".native-flow .native-run");
    composer.focus();
    for (const mode of ["composing", "legacy"]) {
      keydown(composer, "Escape", mode);
      await frame();
      check(
        runs[0].isConnected &&
          composer.value === draft &&
          one(".activity-drawer.is-open"),
        "ime_outer_escape",
      );
    }
    const summary = (run) => run.querySelector("summary").textContent;
    const receipts = of("activity.updated").filter((e) =>
      ["command", "file"].includes(e.payload.kind),
    );
    check(
      receipts.length === 3 &&
        receipts.every((e) => e.turnId === starts[2].turnId),
      "native_receipt_owner",
    );
    check(
      runs.every((run, i) =>
        summary(run).endsWith(
          `#${starts[2 - i].seq} · #${ends[2 - i].seq} · ${i === 1 ? "中断" : "已完成"}`,
        ),
      ) &&
        summary(runs[2]).includes("原生 Plan") &&
        !one(".workflow-node") &&
        !runs[1].querySelector("li") &&
        !runs[2].querySelector("li"),
      "native_run_scope",
    );
    const steps = [...runs[0].querySelectorAll("li")];
    check(
      steps.length === 2 &&
        steps[0].textContent.includes(
          `#${receipts[0].seq} · #${receipts[1].seq}`,
        ) &&
        steps[0].textContent.includes("退出码 0") &&
        steps[1].textContent.includes(`#${receipts[2].seq}`) &&
        steps[1].textContent.includes("已拒绝"),
      "native_tool_receipts",
    );
    steps[0].querySelector(".execution-preview summary").click();
    await wait("native_command_open", () =>
      steps[0].querySelector(".execution-preview[open] pre"),
    );
    check(
      steps[0].querySelector(".execution-preview[open] pre")?.textContent ===
        "printf F1_RECEIPT",
      "native_command_detail",
    );
    runs[1].querySelector("summary").click();
    await wait("native_turn_open", () => runs[1].open);
    runs[1].querySelector(".native-instance").click();
    await wait(
      "native_location",
      () =>
        one(".instance-detail > small")?.textContent ===
        `main ${starts[1].turnId}`,
    );
    check(
      all(".instance-entry").length === 1 &&
        all('.instance-filters .ui-check[aria-checked="true"]').length === 2 &&
        one('.agent-monitor [role="status"]')?.textContent.includes(
          "临时显示",
        ) &&
        sends === 3 &&
        creates === 1 &&
        !of("run.fact").length &&
        all(".thread-item").length === 1 &&
        !one(".instance-detail .execution-preview"),
      "native_extra_request",
    );
    const filter = one(".instance-filters .ui-check");
    filter.click();
    await wait("monitor_show_all", () => all(".instance-entry").length === 3);
    check(
      one(".instance-detail > small")?.textContent ===
        `main ${starts[1].turnId}`,
      "monitor_target_changed",
    );
    filter.click();
    await wait(
      "monitor_hide_all",
      () => !one(".instance-detail") && !one(".instance-entry"),
    );
    check(
      !one(".attempt-actions") &&
        composer.value === draft &&
        sends === 3 &&
        creates === 1,
      "monitor_extra_action",
    );
    one(".send-button[type=submit]").click();
    const retry = () => one(".history-readonly-notice button:enabled");
    await wait(
      "missing_group",
      () => refusedSend && retry() && one("textarea:disabled")?.value === draft,
    );
    check(
      !one(".send-button:enabled") && one('.thread-item[aria-current="page"]'),
      "missing_send_enabled",
    );
    retry().click();
    await wait(
      "open_refused",
      () =>
        refusedOpen &&
        retry() &&
        one(".error-banner")?.textContent.includes("无法核实这条对话"),
    );
    check(
      one(".connection-state.is-ready") &&
        one("textarea:disabled")?.value === draft &&
        !reopened,
      "refused_detached",
    );
    retry().click();
    await wait(
      "same_group_reopened",
      () =>
        reopened === 1 &&
        !retry() &&
        one("textarea:enabled")?.value === draft &&
        all(".message-assistant").length === 3,
    );
    replayPages.verify(events, starts[2].turnId);
    check(local(), "reopened_storage");
    check(
      beforeReopen.length === 6 &&
        JSON.stringify(summaries()) === JSON.stringify(snapshot) &&
        JSON.stringify(transcript()) === JSON.stringify(beforeReopen) &&
        !one(".error-banner") &&
        all(".thread-item").length === 1 &&
        all(".message-user").length === 3 &&
        creates === 1 &&
        sends === 3 &&
        of("turn.started").length === 3,
      "reopen_resent",
    );
    await wait("reopened_draft_saved", () =>
      one('.thread-item[aria-current="page"] .session-draft'),
    );
    await wait("inbox_settled", () => one('.inbox-toggle[aria-busy="false"]'));
    one(".inbox-toggle").click();
    await wait("inbox_ready", () => one(".inbox-list") && !one(".inbox-more"));
    one(".inbox-toggle").click();
    phase = "layout_import";
    const { verifyLargeLayout } = await import("/test/large-layout-window.ts");
    measuringLayout = true;
    await verifyLargeLayout({ stage, wait, keydown });
    phase = "long_transcript_import";
    const { verifyLongTranscript } =
      await import("/test/long-transcript-window.ts");
    await verifyLongTranscript(wait);
    check(
      !extraCommands &&
        creates === 1 &&
        sends === 3 &&
        all(".thread-item").length === 1 &&
        all(".message-user").length === 3 &&
        of("turn.started").length === 3,
      "layout_extra_" + (unexpectedKind ?? "projection"),
    );
    measuringLayout = false;
    const field = one(".composer-surface textarea:enabled");
    const edit = (value) => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    edit("/compact other");
    await wait(
      "compact_args",
      () =>
        one(".send-button:disabled") &&
        one(".composer-routing")?.textContent.includes("/compact alone"),
    );
    edit("/compact");
    await wait(
      "compact_enabled",
      () =>
        one(".send-button:enabled") &&
        one(".composer-routing")?.textContent.includes(
          "Some details may be lost",
        ),
    );
    one(".send-button").click();
    await wait(
      "compact_running",
      () =>
        one(".compact-status")?.textContent.includes("Compacting") &&
        one(".stop-button:enabled"),
    );
    await wait(
      "compact_complete",
      () =>
        one(".compact-status")?.textContent.includes("Context compacted") &&
        of("turn.completed").length === 3 &&
        one("textarea:enabled"),
    );
    const compact = of("turn.started").at(-1);
    check(
      creates === 1 &&
        sends === 4 &&
        compact.payload.nativeMode === "compact" &&
        compact.threadId === dropped.threadId &&
        compact.sessionId === dropped.sessionId &&
        of("turn.completed").at(-1).turnId === compact.turnId &&
        of("agent.observed").filter(
          (e) => e.turnId === compact.turnId && e.payload.kind === "compacted",
        ).length === 1 &&
        all(".message-user").length === 4 &&
        all(".message-assistant").length === 3 &&
        !of("run.fact").length,
      "compact_binding",
    );
    edit("/compact");
    await wait(
      "compact_repeat",
      () =>
        one(".send-button:disabled") &&
        one(".composer-routing")?.textContent.includes("/compact alone"),
    );
    edit("@");
    await wait(
      "reference_menu",
      () => one(".reference-menu") && !one(".send-button:enabled"),
    );
    const reference = all(".reference-menu button").find((b) =>
      b.textContent.includes("重复回调不得重复记账"),
    );
    check(reference, "reference_not_found");
    reference.click();
    await wait("reference_added", () => one(".draft-chip") && !field.value);
    one(".draft-chip button:last-child").click();
    await wait("reference_removed", () => !one(".draft-chip"));
    const branch = one(
      '.message-assistant button[aria-label="Branch from here"]',
    );
    check(branch, "missing_branch");
    const point = branch.closest("[data-message-id]").dataset.messageId;
    const bookmark = () => one(".message-assistant .bookmark-action:enabled");
    await wait(
      "bookmark_ready",
      () => bookmark() && one(".message-assistant .save-answer"),
    );
    bookmark().click();
    await wait(
      "bookmark_added",
      () =>
        bookmark()?.getAttribute("aria-pressed") === "true" &&
        one(".message-shelf-toggle small")?.textContent === "1",
    );
    branch.click();
    branch.click();
    await wait(
      "branch_open",
      () =>
        one(".desk-extras button") &&
        all(".message-user").length === 1 &&
        all(".message-assistant").length === 1,
    );
    check(
      forks === 1 &&
        sends === 4 &&
        !one(".approval-card") &&
        !one(".outbox-row"),
      "branch_side_effect",
    );
    const origin = () => one(".desk-extras .branch-origin:enabled");
    await wait(
      "branch_title",
      () => origin()?.querySelector("bdi")?.textContent,
    );
    origin().click();
    const located = () =>
      one(".message-assistant[data-located]")?.dataset.messageId;
    const back = () => one(".global-return:enabled");
    await wait(
      "branch_return",
      () =>
        all(".message-user").length === 4 &&
        located() === point &&
        back()?.textContent === "Back to branch",
    );
    back().click();
    await wait(
      "branch_roundtrip",
      () =>
        origin() && !one(".search-visit") && all(".message-user").length === 1,
    );
    origin().click();
    await wait("branch_again", () => located() === point && back());
    one(".search-visit button:last-child").click();
    await wait("branch_dismiss", () => !one(".search-visit"));
    const manage = async (action) => {
      const trigger = () =>
        one('.thread-item[aria-current="page"]')
          ?.closest(".thread-row")
          ?.querySelector(".thread-actions-trigger:enabled");
      await wait(
        "session_trigger_" + action,
        () => trigger() && one(".session-library"),
      );
      trigger().click();
      const selector = `.session-context-item[data-action="${action}"]:not([data-disabled])`;
      await wait("session_menu_" + action, () => one(selector));
      one(selector).click();
      await wait("session_menu_closed", () => !one(".session-context-menu"));
    };
    await manage("pin");
    await wait("session_pinned", () => one(".library-pin"));
    await manage("favorite");
    await wait("session_favorite", () => one(".library-star"));
    one('[data-shelf="favorites"]').click();
    await wait("session_collected", () =>
      one(".library-item")?.textContent.includes("CORAX_RECOVER_F1"),
    );
    one('[data-shelf="favorites"]').click();
    await manage("archive");
    await wait(
      "session_archived",
      () =>
        !one(".library-pin") &&
        all(".thread-item").length === 1 &&
        !one(".message-user"),
    );
    one('[data-shelf="archived"]').click();
    await wait("session_recoverable", () =>
      one(".library-item .icon-button:enabled"),
    );
    one(".library-item .icon-button").click();
    await wait(
      "session_restored",
      () =>
        all(".thread-item").length === 2 &&
        one(".library-star") &&
        !one(".library-pin"),
    );
    const selectOther = () =>
      one(".thread-item:enabled:not([aria-current])").click();
    const editParentDraft = (value) => {
      const box = one(".composer-surface textarea:enabled");
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(box, value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await wait(
      "draft_group_available",
      () =>
        one(".thread-item:enabled .library-star") &&
        one(".thread-actions-trigger:enabled"),
    );
    one(".thread-item:enabled .library-star").closest("button").click();
    await wait(
      "draft_group",
      () => one("textarea:enabled") && all(".message-user").length === 4,
    );
    editParentDraft("unsent in parent");
    await wait("draft_parent_saved", () =>
      one('.thread-item[aria-current="page"] .session-draft'),
    );
    selectOther();
    await wait(
      "draft_child_empty",
      () =>
        all(".message-user").length === 1 &&
        one("textarea:enabled")?.value === "",
    );
    selectOther();
    await wait(
      "draft_parent_back",
      () =>
        all(".message-user").length === 4 &&
        one("textarea:enabled")?.value === "unsent in parent",
    );
    editParentDraft("");
    await wait("draft_cleared", () => !one(".session-draft"));
    selectOther();
    await wait(
      "branch_child_ready",
      () =>
        origin() &&
        one('.message-assistant button[aria-label="Branch from here"]'),
    );
    const inherited = one(".message-assistant").dataset.messageId;
    check(
      inherited.startsWith("history:") &&
        one(".message-user").dataset.messageSeq ===
          one(".message-assistant").dataset.messageSeq,
      "branch_batch",
    );
    editParentDraft("child only");
    await wait("branch_child_draft", () =>
      one('.thread-item[aria-current="page"] .session-draft'),
    );
    one('.message-assistant button[aria-label="Branch from here"]').click();
    await wait(
      "nested_open",
      () =>
        forks === 2 &&
        origin() &&
        one(".message-assistant")?.dataset.messageId !== inherited &&
        one("textarea:enabled")?.value === "",
    );
    origin().click();
    await wait(
      "nested_point",
      () =>
        located() === inherited &&
        back() &&
        one("textarea:enabled")?.value === "child only",
    );
    back().click();
    await wait(
      "nested_back",
      () =>
        origin() &&
        !one(".search-visit") &&
        one("textarea:enabled")?.value === "" &&
        one(".message-assistant")?.dataset.messageId !== inherited,
    );
    one(".message-shelf-toggle").click();
    await wait(
      "bookmark_list",
      () =>
        one(".shelf-jump:enabled") && one('.message-shelf[aria-busy="false"]'),
    );
    one(".shelf-jump").click();
    await wait(
      "bookmark_jump",
      () => located() === point && back() && all(".message-user").length === 4,
    );
    await wait("bookmark_remove", () =>
      one(".message-shelf-row .icon-button:enabled"),
    );
    one(".message-shelf-row .icon-button").click();
    await wait(
      "bookmark_removed",
      () =>
        bookmark()?.getAttribute("aria-pressed") === "false" &&
        !one(".shelf-jump"),
    );
    one(".search-visit button:last-child").click();
    editParentDraft("keep this parent draft");
    const question = () =>
      all(".message-user").find(
        (m) =>
          m.querySelector(".message-body")?.textContent ===
          "重复回调不得重复记账",
      );
    await wait(
      "edit_ready",
      () =>
        question()?.querySelector(".edit-branch:enabled") &&
        one('.thread-item[aria-current="page"] .session-draft'),
    );
    question().querySelector(".edit-branch").click();
    await wait(
      "edit_refilled",
      () =>
        origin() &&
        !question() &&
        one("textarea:enabled")?.value === "重复回调不得重复记账",
    );
    editParentDraft("changed in branch");
    await wait("edit_saved", () =>
      one('.thread-item[aria-current="page"] .session-draft'),
    );
    origin().click();
    await wait(
      "edit_origin",
      () =>
        question()?.matches("[data-located]") &&
        one("textarea:enabled")?.value === "keep this parent draft" &&
        back(),
    );
    back().click();
    await wait(
      "edit_return",
      () => origin() && one("textarea:enabled")?.value === "changed in branch",
    );
    check(sends === 4 && !nativeHistory, "management_side_effect");
    check(!nativeHistory, "native_history_called");
    location.hash = "passed";
  } catch (error) {
    const reason =
      phase === "stop_request" && error.message === "timeout_stop_request"
        ? "stop_" +
          of("turn.interrupt_requested").length +
          "_" +
          of("turn.interrupted").length
        : phase === "gap" && error.message === "timeout_gap"
          ? "gap_" + (text()?.length ?? 0) + "_" + of("message.delta").length
          : error instanceof Error && /^[a-z_]{1,90}$/.test(error.message)
            ? error.message
            : "failed_" + phase;
    location.hash = "failed:" + reason;
  } finally {
    WebSocket.prototype.send = send;
    replayPages?.dispose();
    observer?.close();
  }
})();
