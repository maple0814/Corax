// Fixed WebView-only test program, embedded by the debug smoke Cargo feature.
(async () => {
  const select = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  let checkpoint = "startup";
  const wait = async (predicate, timeout = 12000, allowError = false) => {
    const deadline = Date.now() + timeout;
    while (!predicate()) {
      if (Date.now() >= deadline) throw new Error("wait_timeout_" + checkpoint);
      if (!allowError && select(".error-banner"))
        throw new Error("error_banner");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  const check = (ok, message = "assertion_failed") => {
    if (!ok) throw new Error(message);
  };
  const stage = async (name) => {
    checkpoint = name;
    location.hash = name;
    await wait(() => location.hash === `#ack-${name}`, 4000);
  };
  let socket;
  let observer;
  try {
    const historyChecks = window.__coraxHistoryChecks({ check, select, wait });
    const showThreads = async () => {
      if (!select(".sidebar-new-thread")) select(".sidebar-brand").click();
      await wait(() => select(".sidebar-new-thread:enabled"));
    };
    const newThread = async () => {
      await showThreads();
      select(".sidebar-new-thread").click();
      await wait(
        () =>
          select("textarea:enabled") &&
          !select(".history-readonly-notice") &&
          !select(".message"),
      );
    };
    await wait(() => select(".connection-state.is-ready"));
    if (window.__coraxRestartSmoke) {
      await showThreads();
      await wait(
        () =>
          select(".history-readonly-notice") &&
          all(".thread-item").length === 3,
      );
      const filterHistory = (text) => {
        const filter = select(".history-filter");
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(filter, text);
        filter.dispatchEvent(new Event("input", { bubbles: true }));
      };
      filterHistory("对话 2");
      await wait(
        () =>
          all(".thread-item").length === 1 &&
          select(".thread-item strong").textContent.includes("对话 2"),
      );
      filterHistory("");
      await wait(() => all(".thread-item").length === 3);
      for (const index of [0, 1, 2, 0]) {
        const marker = [
          "CORAX_THIRD_THREAD",
          "CORAX_SECOND_THREAD",
          "CORAX_FIRST_OK",
        ][index];
        const item = all(".thread-item")[index];
        if (!item.hasAttribute("aria-current")) item.click();
        await wait(
          () =>
            select(".connection-state.is-ready") &&
            select(".history-readonly-notice") &&
            select(".message-user")?.textContent.includes(marker) &&
            select(".message-assistant")?.textContent.includes(marker),
        );
        check(
          !select("textarea:enabled") && !select(".approval-card.is-pending"),
          "restored_history_mutable",
        );
        check(
          !select(".model-picker-button:enabled") &&
            all(".context-sources > div").length === 5 &&
            all(".history-details time").length === [1, 2, 4][index],
          "restored_run_context_missing",
        );
        check(
          index === 2
            ? select(".approval-card.is-resolved")?.textContent.includes(
                "已拒绝这一次请求",
              )
            : all(".message-user").length === index + 1 &&
                !select(".approval-card"),
          "history_crossed_threads",
        );
        if (index === 0) await historyChecks.summary(true);
        if (index === 1) {
          select(".activity-drawer-toggle").click();
          await wait(() => select(".activity-drawer.is-open"));
          await historyChecks.runContexts();
          select(".activity-drawer-close").click();
          await wait(() => !select(".activity-drawer.is-open"));
        }
        if (index === 1) await historyChecks.commandPreview();
        else
          check(
            !select(".execution-output")?.textContent.includes(
              "CORAX_ACTIVITY_OK",
            ),
            "activity_crossed_sessions",
          );
      }
      await newThread();
    } else await wait(() => select("textarea:enabled"));
    check(
      document.documentElement.lang === "zh-CN" &&
        select(".empty-state") &&
        !select(".message"),
    );
    const emptyHero = select(".empty-conversation").getBoundingClientRect();
    const emptyComposer = select(".composer-dock").getBoundingClientRect();
    check(
      emptyHero.bottom <= emptyComposer.top &&
        Math.abs((emptyHero.top + emptyComposer.bottom) / 2 - innerHeight / 2) <
          150,
      "empty_prompt_not_centered",
    );
    await stage("ready");
    const editDraft = (text) => {
      const box = select("textarea:enabled");
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      return box;
    };
    const composingBox = editDraft("CORAX_IME_MUST_NOT_SEND");
    composingBox.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        isComposing: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    check(
      !select(".stop-button:enabled") && !select(".message-user"),
      "ime_enter_sent_message",
    );
    editDraft("");
    const response = await fetch("/corax/bootstrap", { cache: "no-store" });
    const data = await response.json();
    check(
      data.port === 4310 &&
        data.protocolVersion === 1 &&
        /^[a-f0-9]{48}$/.test(data.token),
    );
    // This second socket observes the UI's events only. All sends go through React.
    socket = new WebSocket("ws://127.0.0.1:4310/ws", [
      "corax.v1",
      `corax.auth.${data.token}`,
    ]);
    const events = [];
    let ready = false;
    socket.onmessage = ({ data }) => {
      const frame = JSON.parse(data);
      if (frame.kind === "ready") ready = true;
      if (frame.kind === "event") {
        const { type, turnId, sessionId, threadId, itemId, seq, payload } =
          frame.event;
        const { approvalId, expiresAt, occurredAt, status, decision } = payload;
        events.push({
          type,
          turnId,
          sessionId,
          threadId,
          itemId,
          activityKind: type === "activity.updated" ? payload.kind : undefined,
          seq,
          approvalId,
          expiresAt,
          occurredAt,
          status,
          decision,
        });
      }
    };
    await wait(() => ready);
    const send = async (text) => {
      const box = select("textarea:enabled");
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(() => select(".send-button[type=submit]:enabled"));
      select(".send-button").click();
    };
    const ofType = (type) => events.filter((event) => event.type === type);
    const requestFile = () =>
      send(
        "Attempt exactly one file change to create corax-approval-ui-smoke.txt in the current workspace with exactly CORAX_APPROVAL_UI_SMOKE. If approval is declined or expires, do not retry. Stop after this one attempt. Do not run commands or read outside this workspace.",
      );
    if (window.__coraxExpirySmoke) {
      await requestFile();
      await wait(
        () =>
          select(".approval-card.is-pending") &&
          ofType("approval.requested").length,
        50000,
      );
      const [pending] = ofType("approval.requested");
      const deadline = Date.parse(pending.expiresAt);
      check(
        deadline - Date.parse(pending.occurredAt) >= 299000,
        "approval_ttl_short",
      );
      await stage("approval");
      await wait(
        () =>
          select(".approval-card.is-resolved") &&
          ofType("approval.resolved").length,
        330000,
      );
      const [resolved] = ofType("approval.resolved");
      check(
        ["sessionId", "threadId", "turnId", "itemId", "approvalId"].every(
          (field) => pending[field] && pending[field] === resolved[field],
        ) &&
          resolved.status === "expired" &&
          resolved.decision === "decline" &&
          Date.parse(resolved.occurredAt) >= deadline &&
          select(".approval-card.is-resolved").textContent.includes(
            "审批已过期",
          ) &&
          !select(".approval-action"),
        "expiry_state_invalid",
      );
      await stage("expired");
      await wait(
        () =>
          (select("textarea:enabled") && ofType("turn.completed").length) ||
          (select(
            ".approval-card.is-pending .approval-action-cancel:enabled",
          ) &&
            ofType("approval.requested").length === 2),
        50000,
      );
      const retry = ofType("approval.requested")[1];
      if (retry) {
        check(
          retry.turnId === pending.turnId &&
            retry.approvalId !== pending.approvalId &&
            retry.itemId !== pending.itemId,
          "expiry_duplicate_request",
        );
        select(".approval-card.is-pending .approval-action-cancel").click();
        await wait(
          () => select("textarea:enabled") && ofType("turn.interrupted").length,
          15000,
        );
        check(
          ofType("approval.resolved").some(
            (event) =>
              event.approvalId === retry.approvalId &&
              event.status === "cancelled",
          ),
          "expiry_retry_not_cancelled",
        );
      }
      check(
        ofType("approval.requested").filter(
          (event) => event.approvalId === pending.approvalId,
        ).length === 1 &&
          ofType("approval.resolved").filter(
            (event) => event.approvalId === pending.approvalId,
          ).length === 1 &&
          ofType(retry ? "turn.interrupted" : "turn.completed")[0].turnId ===
            pending.turnId,
        "expiry_binding_invalid",
      );
      location.hash = "passed";
      return;
    }
    if (!window.__coraxRestartSmoke) {
      for (const width of [320, 768, 1440]) {
        await stage(`width${width}`);
        await wait(() => window.innerWidth === width);
        await new Promise((resolve) => setTimeout(resolve, 300));
        check(document.documentElement.scrollWidth <= width);
        for (const item of [
          "textarea",
          ".send-button",
          ".model-picker-button",
        ]) {
          const box = select(item).getBoundingClientRect();
          check(
            box.width > 0 &&
              box.left >= 0 &&
              box.right <= width &&
              box.bottom <= innerHeight,
          );
        }
        const sidebar = select("#thread-navigation");
        if (width <= 899) {
          const menu = select(".mobile-nav-button");
          check(
            menu.getBoundingClientRect().width > 0 &&
              sidebar.inert &&
              sidebar.getAttribute("aria-hidden") === "true" &&
              !select(".sidebar-backdrop"),
            "compact_navigation_closed",
          );
          menu.click();
          await wait(() => {
            const bounds = sidebar.getBoundingClientRect();
            return (
              menu.getAttribute("aria-expanded") === "true" &&
              !sidebar.inert &&
              select(".sidebar-backdrop") &&
              Math.abs(bounds.left) < 1 &&
              bounds.right <= width
            );
          });
          window.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          );
          await wait(
            () =>
              menu.getAttribute("aria-expanded") === "false" && sidebar.inert,
          );
          menu.click();
          await wait(() => select(".sidebar-backdrop"));
          select(".sidebar-backdrop").click();
          await wait(
            () =>
              menu.getAttribute("aria-expanded") === "false" && sidebar.inert,
          );
        }
      }
      const heading = select(".workspace-breadcrumb strong");
      const previous = heading.textContent;
      heading.textContent = "a-long-workspace-name-that-needs-to-truncate";
      check(
        select(".workspace-titlebar").scrollWidth <=
          select(".workspace-titlebar").clientWidth,
        "long_workspace_overflow",
      );
      heading.textContent = previous;
    }
    const replies = () => all(".message-assistant .message-body");
    const firstPrefix = new Map();
    const seenStreaming = new Set();
    let requested = false;
    let confirmedAfterRequest = false;
    observer = new MutationObserver(() => {
      replies().forEach((node, index) => {
        if (node.textContent && node.getAttribute("aria-live") === "polite") {
          const prefix = firstPrefix.get(index);
          if (!prefix) firstPrefix.set(index, node.textContent);
          else if (
            node.textContent.startsWith(prefix) &&
            node.textContent.length > prefix.length
          )
            seenStreaming.add(index);
        }
      });
      if (
        select(".stop-button:disabled")?.textContent.includes(
          "等待 Codex 停止",
        ) &&
        select(".activity-list")?.textContent.includes("已请求停止")
      )
        requested = true;
      if (
        requested &&
        select(".activity-list")?.textContent.includes("Codex 已确认中断")
      )
        confirmedAfterRequest = true;
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
    const markers = window.__coraxRestartSmoke
      ? ["CORAX_RESTART_OK"]
      : ["CORAX_FIRST_OK", "CORAX_SECOND_OK"];
    for (const [i, marker] of markers.entries()) {
      await stage(
        window.__coraxRestartSmoke ? "restart" : i ? "second" : "first",
      );
      await send(
        `Do not use any tools. Reply with ${marker} followed by the numbers 1 through 25 in order, separated by spaces. Nothing else.`,
      );
      await wait(() => select(".stop-button:enabled"));
      await wait(
        () =>
          ofType("turn.completed").length === i + 1 &&
          select("textarea:enabled") &&
          replies()[i]?.textContent.includes(marker),
        50000,
      );
      const terminal = ofType("turn.completed")[i];
      check(
        replies()[i].textContent.trim().split(/\s+/).join(" ") ===
          [marker, ...Array.from({ length: 25 }, (_, index) => index + 1)].join(
            " ",
          ),
      );
      check(
        seenStreaming.has(i) &&
          ofType("message.delta").filter(
            (e) => e.turnId === terminal.turnId && e.seq < terminal.seq,
          ).length > 1,
      );
      check(
        !replies()[i].hasAttribute("aria-live") &&
          select(".activity-list").textContent.includes("回合完成"),
      );
    }
    if (!window.__coraxRestartSmoke) {
      checkpoint = "search";
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "f",
          metaKey: true,
          bubbles: true,
        }),
      );
      await wait(() => select(".conversation-search input"));
      editDraft("");
      const search = select(".conversation-search input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(search, "CORAX_SECOND_OK");
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(
        () =>
          select(".conversation-search").textContent.includes("2 条匹配") &&
          select(".message-content mark")?.textContent === "CORAX_SECOND_OK",
      );
      select(".conversation-search button").click();

      select(".composer-icon-button").click();
      await wait(() => select("#quick-prompts"));
      check(
        all("#quick-prompts > button").length === 3,
        "quick_prompts_missing",
      );
      select("#quick-prompts .prompt-popover-heading button").click();

      select(".sidebar-brand").click();
      await wait(() => select(".sidebar-settings-button"));
      select(".sidebar-settings-button").click();
      await wait(() => select(".settings-page"));
      check(
        select(".settings-navigation") && select(".settings-content"),
        "settings_columns_missing",
      );
      checkpoint = "executor";
      const executor = select("#executor select");
      check(
        executor && executor.value === "" && executor.options.length >= 3,
        "executor_options_missing",
      );
      for (const value of [executor.options[1].value, ""]) {
        const previousForm = select("#memory form");
        executor.value = value;
        executor.dispatchEvent(new Event("change", { bubbles: true }));
        await wait(
          () =>
            executor.value === value &&
            previousForm !== select("#memory form") &&
            select("#memory form button:enabled"),
        );
      }
      checkpoint = "memory";
      await wait(() => select("#memory form button:enabled"));
      for (const [input, value] of [
        [select("#memory form > input"), "language"],
        [select("#memory .memory-value"), "中文"],
      ]) {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      checkpoint = "memory_propose";
      await wait(() => select("#memory form button:enabled"));
      select("#memory form button").click();
      await wait(() =>
        select("#memory article small")?.textContent.includes("用户输入"),
      );
      checkpoint = "memory_confirm";
      select("#memory article button").click();
      await wait(() =>
        select("#memory article")?.textContent.includes("生效中"),
      );
      checkpoint = "memory_revoke";
      select("#memory article button").click();
      await wait(() =>
        select("#memory article")?.textContent.includes("已撤销"),
      );
      checkpoint = "memory_delete";
      select("#memory article button").click();
      await wait(() => !select("#memory article"));
      checkpoint = "extensions";
      for (const [label, status] of [
        ["启用", "已启用"],
        ["停用", "已停用"],
        ["预览卸载", "保留历史"],
        ["确认卸载", "已核验移除"],
      ]) {
        const find = () =>
          all("#extensions button:enabled").find(
            (x) => x.textContent === label,
          );
        await wait(find);
        find().click();
        await wait(() =>
          select("#extensions [role=status]")?.textContent.includes(status),
        );
      }
      checkpoint = "preferences";
      const languageOptions = all(".language-option");
      languageOptions[1].click();
      await wait(() => document.documentElement.lang === "en-US");
      languageOptions[0].click();
      await wait(() => document.documentElement.lang === "zh-CN");
      const themeOptions = all(".settings-theme-options .theme-option");
      themeOptions[1].click();
      await wait(() => document.documentElement.dataset.theme === "light");
      themeOptions[2].click();
      await wait(() => document.documentElement.dataset.theme === "dark");
      themeOptions[0].click();
      await wait(
        () =>
          document.documentElement.dataset.theme ===
          (matchMedia("(prefers-color-scheme: light)").matches
            ? "light"
            : "dark"),
      );
      select(".settings-back-button").click();
      checkpoint = "drawer";
      await wait(() => !select(".settings-page"));

      check(
        select(".composer-mode")?.getAttribute("title") ===
          "Codex 可以查看项目和回答问题，不能修改工作区文件。",
        "permission_context_missing",
      );
      check(
        select(".model-picker-button") && select(".workspace-branch"),
        "composer_context_missing",
      );
      select(".model-picker-button").click();
      await wait(() => select(".model-picker-menu"));
      check(select(".model-picker-search"), "model_search_missing");
      select(".model-picker-button").click();

      document.documentElement.dataset.coraxFailure = "runner_start_failed";
      window.dispatchEvent(new Event("corax-startup-failure"));
      await new Promise((resolve) => setTimeout(resolve, 50));
      check(
        select(".connection-state.is-error") && select(".error-banner"),
        "startup_failure_not_visible",
      );
      delete document.documentElement.dataset.coraxFailure;
      select(".header-reconnect").click();
      await wait(
        () =>
          select(".connection-state.is-ready") &&
          select("textarea:enabled") &&
          !select(".error-banner"),
        12000,
        true,
      );

      select(".activity-drawer-toggle").click();
      await wait(
        () =>
          select(".activity-drawer-toggle").getAttribute("aria-expanded") ===
            "true" && all(".activity-entry").length > 0,
      );
      check(
        all(".context-sources > div").length === 5 &&
          all(".history-details time").length === 2 &&
          select(".copy-history-summary"),
        "run_context_missing",
      );
      const firstTurn = ofType("turn.completed")[0].turnId;
      const lastReply = ofType("message.delta")
        .filter((event) => event.turnId === firstTurn)
        .at(-1);
      await historyChecks.runContexts(lastReply.seq);
      select(".activity-drawer-toggle").click();
      await wait(() => !select(".activity-drawer.is-open"));
      await stage("stopping");
      await send(
        "Without using tools, write 300 numbered sentences about trees, one per line.",
      );
      await wait(() => select(".stop-button:enabled"));
      select(".stop-button").click();
      await wait(
        () =>
          confirmedAfterRequest &&
          ofType("turn.interrupted").length === 1 &&
          select("textarea:enabled"),
      );
      const request = ofType("turn.interrupt_requested")[0];
      const stopped = ofType("turn.interrupted")[0];
      check(
        request.turnId === stopped.turnId &&
          request.seq < stopped.seq &&
          ofType("turn.failed").length === 0,
        "stop_order_invalid",
      );

      await stage("approval");
      await requestFile();
      await wait(() => select(".approval-card.is-pending"), 50000);
      document.documentElement.dataset.coraxFailure = "runner_start_failed";
      window.dispatchEvent(new Event("corax-startup-failure"));
      await wait(
        () =>
          select(".connection-state.is-error") && select(".header-reconnect"),
        4000,
        true,
      );
      delete document.documentElement.dataset.coraxFailure;
      select(".header-reconnect").click();
      await wait(
        () =>
          select(".connection-state.is-working") && !select(".error-banner"),
        12000,
        true,
      );
      check(
        all(".approval-card.is-pending").length === 1 &&
          ofType("approval.requested").length === 1 &&
          !ofType("approval.resolved").length,
        "approval_reconnect_changed_request",
      );
      if (!select(".sidebar-settings-button")) select(".sidebar-brand").click();
      await wait(() => select(".sidebar-settings-button"));
      select(".sidebar-settings-button").click();
      await wait(() => select(".settings-page"));
      all(".language-option")[1].click();
      await wait(() => document.documentElement.lang === "en-US");
      select(".settings-back-button").click();
      await wait(
        () =>
          select(".approval-action-decline")?.textContent.includes("Decline") &&
          select(".approval-action-cancel")?.textContent.includes(
            "Cancel turn",
          ),
      );
      select(".sidebar-settings-button").click();
      await wait(() => select(".settings-page"));
      all(".language-option")[0].click();
      await wait(() => document.documentElement.lang === "zh-CN");
      select(".settings-back-button").click();
      await wait(() =>
        select(".approval-action-decline")?.textContent.includes("拒绝"),
      );
      check(
        select(".approval-action-decline:enabled") &&
          select(".approval-action-cancel:enabled"),
        "approval_actions_missing",
      );
      select(".approval-action-decline").click();
      await wait(
        () =>
          ofType("approval.resolved").length === 1 &&
          select(".approval-card.is-resolved") &&
          ofType("turn.completed").length === 3 &&
          select("textarea:enabled"),
        50000,
      );
      check(
        select(".approval-card").textContent.includes("已拒绝这一次请求"),
        "approval_decline_not_visible",
      );
    }
    const [session] = ofType("session.started");
    check(
      ofType("session.started").length === 1 &&
        session.threadId &&
        session.sessionId,
      "session_identity_invalid",
    );
    check(
      events.every(
        (e) =>
          e.sessionId === session.sessionId && e.threadId === session.threadId,
      ),
      "event_binding_invalid",
    );
    check(
      new Set(ofType("turn.completed").map((e) => e.turnId)).size ===
        (window.__coraxRestartSmoke ? markers.length : markers.length + 1),
      "terminal_turn_count_invalid",
    );
    if (!window.__coraxRestartSmoke) {
      for (const marker of ["CORAX_SECOND_THREAD", "CORAX_THIRD_THREAD"]) {
        await newThread();
        const request = () =>
          send(`Do not use tools. Reply only with ${marker}.`);
        if (marker === "CORAX_THIRD_THREAD") {
          const count = ofType("turn.completed").length;
          await historyChecks.offlineReply(
            request,
            () => ofType("turn.completed").length === count + 1,
          );
        } else await request();
        await wait(
          () =>
            select("textarea:enabled") &&
            replies()[0]?.textContent.includes(marker),
          40000,
        );
        check(
          all(".message-user").length === 1 &&
            replies().length === 1 &&
            replies()[0].textContent.trim() === marker &&
            !select(".approval-card"),
          "thread_not_isolated",
        );
        if (marker === "CORAX_THIRD_THREAD") {
          check(!select(".execution-preview"), "activity_crossed_sessions");
          await historyChecks.summary(false);
        } else {
          const count = ofType("turn.completed").length;
          await send(
            "Run exactly the read-only shell command `printf CORAX_ACTIVITY_OK` once in this workspace. Do not read or change any files. Then reply with DONE.",
          );
          await wait(
            () =>
              select("textarea:enabled") &&
              ofType("turn.completed").length === count + 1,
            50000,
          );
          const terminal = ofType("turn.completed").at(-1);
          const tool = ofType("activity.updated").find(
            (e) =>
              e.turnId === terminal.turnId &&
              e.activityKind === "command" &&
              e.status === "completed",
          );
          check(
            tool?.itemId &&
              ofType("activity.updated").some(
                (e) =>
                  e.turnId === terminal.turnId &&
                  e.itemId === tool.itemId &&
                  e.activityKind === "output" &&
                  e.seq < terminal.seq,
              ),
            "command_event_missing",
          );
          await historyChecks.commandPreview();
        }
      }
      const starts = ofType("session.started");
      check(
        new Set(starts.map((e) => e.sessionId)).size === 3 &&
          new Set(starts.map((e) => e.threadId)).size === 3 &&
          events.every((e) =>
            starts.some(
              (s) => s.sessionId === e.sessionId && s.threadId === e.threadId,
            ),
          ),
        "session_thread_mismatch",
      );
    }
    location.hash = "passed";
  } catch (error) {
    const message =
      error instanceof Error && error.message ? error.message : "smoke_failed";
    location.hash = `failed:${/^[a-z_]{1,64}$/.test(message) ? message : "smoke_failed"}`;
  } finally {
    observer?.disconnect();
    socket?.close();
  }
})();
