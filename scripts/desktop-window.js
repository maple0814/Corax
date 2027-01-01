// Fixed WebView-only test program, embedded by the debug smoke Cargo feature.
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

  const select = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  let checkpoint = "startup";
  let observe = () => "";
  const wait = async (predicate, timeout = 12000, allowError = false) => {
    const deadline = Date.now() + timeout;
    while (!predicate()) {
      if (Date.now() >= deadline) {
        const transcript = select(".transcript");
        const geometry =
          checkpoint.startsWith("scroll_") && transcript
            ? `_${Math.round(transcript.scrollTop)}_${Math.round(transcript.scrollHeight)}_${Math.round(transcript.clientHeight)}`
            : "";
        if (checkpoint.startsWith("history_")) {
          const count = all(".thread-item").length;
          const selected = all(".thread-item").findIndex((item) =>
            item.hasAttribute("aria-current"),
          );
          const matches = [
            "CORAX_THIRD_THREAD",
            "CORAX_SECOND_THREAD",
            "CORAX_FIRST_OK",
          ].map((marker) =>
            Number(
              select(".message-assistant")?.textContent.includes(marker) ??
                false,
            ),
          );
          throw new Error(
            `wait_timeout_${checkpoint}_rows_${count}_selected_${selected + 1}_reply_${matches.join("")}`,
          );
        }
        throw new Error(`wait_timeout_${checkpoint}${geometry}${observe()}`);
      }
      if (!allowError && select(".error-banner"))
        throw new Error("error_banner");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  const check = (ok, message = "assertion_failed") => {
    if (!ok) throw new Error(message);
  };
  // This is a geometry check. A hidden WebView may never schedule animation
  // frames; the separate foreground latency probe requires those frames.
  const stableLayout = async (width) => {
    checkpoint = `layout_${width}`;
    let last, since;
    await wait(() => {
      const log = select(".transcript");
      const dock = select(".composer-dock").getBoundingClientRect();
      const size = [
        innerWidth,
        log.clientWidth,
        log.clientHeight,
        log.scrollHeight,
        dock.top,
        dock.height,
      ].join(":");
      if (size !== last) {
        last = size;
        since = performance.now();
      }
      return (
        innerWidth === width &&
        log.clientHeight > 0 &&
        dock.height > 0 &&
        performance.now() - since >= 300
      );
    });
  };
  const checkConversationScroll = async () => {
    checkpoint = "conversation_scroll";
    const transcript = select(".transcript");
    const dock = select(".composer-dock");
    const header = select(".workspace-header");
    const box = select(".composer-surface textarea");
    const content = transcript.querySelector(".transcript-content");
    const atLatest = () =>
      Math.abs(
        content.getBoundingClientRect().bottom -
          transcript.getBoundingClientRect().bottom +
          parseFloat(getComputedStyle(transcript).paddingBottom),
      ) < 2;
    const isDocked = () =>
      Math.abs(dock.getBoundingClientRect().bottom - innerHeight) < 2 &&
      document.scrollingElement.scrollHeight <= innerHeight + 1 &&
      window.scrollY === 0;
    check(
      transcript.scrollHeight > transcript.clientHeight + 100 && isDocked(),
      "transcript_not_contained",
    );
    const activity = select(".activity-drawer-toggle").getBoundingClientRect();
    const branch = select(".workspace-branch").getBoundingClientRect();
    const form = select(".composer-surface").getBoundingClientRect();
    check(
      branch.right <= activity.left &&
        (form.right <= activity.left || form.bottom <= activity.top),
      "activity_covers_composer",
    );
    checkpoint = "scroll_initial_latest";
    await wait(atLatest);
    const top = dock.getBoundingClientRect().top;
    const headerTop = header.getBoundingClientRect().top;
    transcript.dispatchEvent(
      new WheelEvent("wheel", { deltaY: -1000, bubbles: true }),
    );
    transcript.scrollTop = -transcript.scrollHeight;
    checkpoint = "scroll_jump_visible";
    await wait(() => select(".jump-latest"));
    check(
      isDocked() &&
        dock.getBoundingClientRect().top === top &&
        header.getBoundingClientRect().top === headerTop &&
        Math.abs(
          content.getBoundingClientRect().top -
            transcript.getBoundingClientRect().top -
            parseFloat(getComputedStyle(transcript).paddingTop),
        ) < 2,
      "conversation_chrome_moved",
    );
    box.style.height = "160px";
    check(
      isDocked() &&
        dock.getBoundingClientRect().top < top &&
        select(".jump-latest").getBoundingClientRect().bottom <=
          dock.getBoundingClientRect().top,
      "composer_covers_transcript",
    );
    select(".jump-latest").click();
    checkpoint = "scroll_jump_latest";
    await wait(() => !select(".jump-latest") && atLatest());
    box.style.removeProperty("height");
    checkpoint = "scroll_resize_docked";
    await wait(() => isDocked() && atLatest());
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
      if (select("#thread-navigation").inert)
        select(".mobile-nav-button").click();
      await wait(
        () =>
          !select("#thread-navigation").inert &&
          select(".sidebar-settings-button")?.offsetWidth,
      );
    };
    const newThread = async () => {
      await showThreads();
      await wait(() => select(".sidebar-new-thread:enabled")?.offsetWidth);
      select(".sidebar-new-thread").click();
      await wait(
        () =>
          select("textarea:enabled") &&
          !select(".history-readonly-notice") &&
          !select(".message"),
      );
    };
    await wait(() => select(".corax-shell"));
    const splash = select(".startup-splash");
    if (splash) {
      const bounds = splash.getBoundingClientRect();
      check(
        bounds.width === innerWidth &&
          bounds.height === innerHeight &&
          splash.querySelector('img.brand-mark[src="/brand/corax.webp"]') &&
          splash.getAttribute("aria-label"),
        "startup_splash_incomplete",
      );
      if (window.__coraxRestartSmoke) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      }
      await wait(
        () => !select(".startup-splash"),
        window.__coraxRestartSmoke ? 500 : 3000,
      );
    }
    await wait(() => select(".connection-state.is-ready"));
    if (window.__coraxRestartSmoke) {
      await showThreads();
      checkpoint = "history_threads";
      await wait(() => select(".history-readonly-notice"));
      checkpoint = "history_expand";
      const done = select(".done-heading");
      if (!done.disabled && done.getAttribute("aria-expanded") === "false")
        done.click();
      await wait(() => all(".thread-item").length === 3);
      const filterHistory = (text) => {
        const filter = select(".history-filter");
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(filter, text);
        filter.dispatchEvent(new Event("input", { bubbles: true }));
      };
      checkpoint = "history_filter";
      const names = all(".thread-item strong").map((el) => el.textContent);
      filterHistory("#2");
      await wait(
        () =>
          all(".thread-item").length === 1 &&
          select(".thread-item strong").textContent === names[1],
      );
      checkpoint = "history_clear";
      filterHistory("");
      await wait(() => all(".thread-item").length === 3);
      for (const index of [0, 1, 2, 0]) {
        checkpoint = `history_open_${index}`;
        const marker = [
          "CORAX_THIRD_THREAD",
          "CORAX_SECOND_THREAD",
          "CORAX_FIRST_OK",
        ][index];
        const item = all(".thread-item")[index];
        check(item, "thread_label_missing");
        if (!item.hasAttribute("aria-current")) item.click();
        await wait(
          () =>
            select(".connection-state.is-ready") &&
            select(".history-readonly-notice") &&
            select(".message-user")?.textContent.includes(marker) &&
            all(".message-assistant").some((reply) =>
              reply.textContent.includes(marker),
            ),
        );
        check(
          !select("textarea:enabled") && !select(".approval-card.is-pending"),
          "restored_history_mutable",
        );
        select(".activity-drawer-toggle").click();
        await wait(() => select(".history-details"));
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
        checkpoint = `history_details_${index}`;
        if (index === 0) await historyChecks.summary(true);
        if (index === 1) await historyChecks.runContexts();
        select(".activity-drawer-close").click();
        await wait(() => !select(".activity-drawer.is-open"));
        if (index === 1) await historyChecks.commandPreview();
        else
          check(
            !select(".execution-output")?.textContent.includes(
              "CORAX_ACTIVITY_OK",
            ),
            "activity_crossed_sessions",
          );
      }
      checkpoint = "history_new";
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
    // All turns and pending approvals go through React. Only the follow-up
    // fixture sends a duplicate decline for an already closed request.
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
        const {
          approvalId,
          expiresAt,
          occurredAt,
          status,
          decision,
          kind,
          canAccept,
          availableDecisions,
          onlyDecision,
          command,
          cwd,
        } = payload;
        events.push({
          type,
          turnId,
          sessionId,
          threadId,
          itemId,
          activityKind: type === "activity.updated" ? payload.kind : undefined,
          activityStatus:
            type === "activity.updated" ? payload.status : undefined,
          activityCommand:
            type === "activity.updated" && payload.kind === "command"
              ? payload.command
              : undefined,
          activityExitCode:
            type === "activity.updated" && payload.kind === "command"
              ? payload.exitCode
              : undefined,
          activityChanges:
            type === "activity.updated" && payload.kind === "file"
              ? payload.changes
              : undefined,
          activityDelta:
            type === "activity.updated" && payload.kind === "output"
              ? payload.delta
              : undefined,
          report:
            type === "diagram.created" &&
            window.__coraxPaymentAction === "native-report"
              ? payload
              : undefined,
          seq,
          approvalId,
          expiresAt,
          occurredAt,
          status,
          decision,
          kind,
          canAccept,
          availableDecisions,
          onlyDecision,
          command,
          cwd,
        });
      }
    };
    await wait(() => ready);
    const chooseAsk = async () => {
      const trigger = select(".permission-control .composer-mode");
      if (
        !trigger?.dataset.permission ||
        trigger.dataset.permission === "approval-required"
      )
        return;
      trigger.click();
      const choice =
        '.permission-choices button[data-mode="approval-required"]:enabled';
      await wait(() => select(choice));
      select(choice).click();
      await wait(
        () =>
          trigger.dataset.permission === "approval-required" &&
          !select(".permission-menu"),
      );
    };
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
    observe = () =>
      `_ws${socket.readyState}_start${ofType("turn.started").length}_done${ofType("turn.completed").length}_fail${ofType("turn.failed").length}_stop${ofType("turn.interrupted").length}_ask${ofType("approval.requested").length}_ans${ofType("approval.resolved").length}_ui${Number(!!select("textarea:enabled"))}`;
    const requestFile = async () => {
      await chooseAsk();
      return send(
        "Use apply_patch once to create corax-approval-ui-smoke.txt in the current workspace with exactly CORAX_APPROVAL_UI_SMOKE. If approval is declined, cancelled or expires, do not retry. Stop after this one attempt. Do not run commands or read outside this workspace.",
      );
    };
    if (window.__coraxPaymentAction) {
      await chooseAsk();
      await window.__coraxNativePayment({
        send,
        wait,
        stage,
        select,
        all,
        events,
        ofType,
        checkClosedDecline: async (receipt) => {
          check(
            window.__coraxPaymentAction === "native-followup" &&
              receipt.status === "responded" &&
              receipt.decision === "decline" &&
              receipt.approvalId &&
              receipt.sessionId,
            "invalid_closed_decline",
          );
          const requestId = "f2-closed-decline";
          let result;
          const listen = ({ data }) => {
            const frame = JSON.parse(data);
            if (frame.kind === "result" && frame.requestId === requestId)
              result = frame;
          };
          socket.addEventListener("message", listen);
          try {
            socket.send(
              JSON.stringify({
                version: 1,
                requestId,
                command: {
                  type: "approval.respond",
                  sessionId: receipt.sessionId,
                  approvalId: receipt.approvalId,
                  decision: "decline",
                },
              }),
            );
            await wait(() => result, 5000);
            check(
              result.ok === false &&
                result.error?.code === "approval_already_resolved" &&
                ofType("approval.resolved").filter(
                  (e) => e.approvalId === receipt.approvalId,
                ).length === 1,
              "f2_duplicate_decline",
            );
          } finally {
            socket.removeEventListener("message", listen);
          }
        },
        check,
        mark: (key) => {
          checkpoint = key;
        },
      });
      location.hash = "passed";
      return;
    }
    if (window.__coraxApprovalSmoke) {
      await chooseAsk();
      checkpoint = "file_send";
      await send(
        "Use apply_patch once to replace the single line before in the existing target.txt with approved, keeping the trailing newline. Do not create, delete, or change any other file, run shell commands, read any other file, or use orchestration. If not approved, stop without retrying.",
      );
      const approve = async (index, kind, command) => {
        checkpoint = `${kind}_request`;
        await wait(() => ofType("approval.requested").length > index, 50000);
        const pending = ofType("approval.requested")[index];
        const start = ofType("turn.started")[index];
        check(
          ofType("approval.requested").length === index + 1 &&
            start?.seq < pending.seq &&
            ["sessionId", "threadId", "turnId"].every(
              (field) => pending[field] && start[field] === pending[field],
            ) &&
            pending.itemId &&
            pending.approvalId &&
            pending.status === "requested" &&
            pending.kind === kind &&
            pending.canAccept === true &&
            Array.isArray(pending.availableDecisions) &&
            pending.availableDecisions.includes("accept") &&
            pending.onlyDecision === undefined,
          "approval_scope_invalid",
        );
        if (!command) {
          const change = events.find(
            (event) =>
              event.activityKind === "file" &&
              event.activityStatus === "running" &&
              ["sessionId", "threadId", "turnId", "itemId"].every(
                (field) => event[field] === pending[field],
              ),
          );
          check(
            change?.activityChanges?.length === 1 &&
              change.activityChanges[0].path === "target.txt" &&
              ["add", "update"].includes(change.activityChanges[0].operation),
            "approval_file_scope_invalid",
          );
        } else {
          const commandVariants = [
            command,
            `/bin/zsh -lc '${command}'`,
            `/bin/zsh -c '${command}'`,
            `/bin/bash -lc '${command}'`,
            `/bin/bash -c '${command}'`,
            `/bin/sh -lc '${command}'`,
            `/bin/sh -c '${command}'`,
          ];
          check(
            commandVariants.includes(pending.command) &&
              pending.cwd === window.__coraxApprovalWorkspace,
            "approval_command_scope_invalid",
          );
        }
        const currentCard = () =>
          all(".approval-card.is-pending").find(
            (card) =>
              card.dataset.approvalId === pending.approvalId &&
              card.dataset.turnId === pending.turnId,
          );
        checkpoint = `${kind}_card`;
        await wait(currentCard, 3000);
        await stage(command ? "command_approval" : "approval");
        const allow = currentCard()?.querySelector(
          ".approval-action-allow:enabled",
        );
        check(allow, "approval_allow_unavailable");
        checkpoint = `${kind}_receipt`;
        allow.click();
        await wait(
          () => ofType("approval.resolved").length === index + 1,
          50000,
        );
        const resolved = ofType("approval.resolved")[index];
        check(
          ["sessionId", "threadId", "turnId", "itemId", "approvalId"].every(
            (field) => pending[field] && pending[field] === resolved[field],
          ) &&
            pending.seq < resolved.seq &&
            resolved.status === "responded" &&
            resolved.decision === "accept",
          "approval_accept_receipt_invalid",
        );
        return resolved;
      };
      const fileApproval = await approve(0, "file_change");
      checkpoint = "file_completion";
      await wait(
        () =>
          ofType("turn.completed").length === 1 && select("textarea:enabled"),
        50000,
      );
      checkpoint = "command_send";
      await send(
        "Run exactly `printf CORAX_APPROVAL_COMMAND_PASSED > command-result.txt` from the current workspace and then stop. Do not run any other command or read outside this workspace.",
      );
      const commandApproval = await approve(
        1,
        "command",
        "printf CORAX_APPROVAL_COMMAND_PASSED > command-result.txt",
      );
      check(
        ["sessionId", "threadId"].every(
          (field) =>
            fileApproval[field] &&
            fileApproval[field] === commandApproval[field],
        ) &&
          fileApproval.turnId !== commandApproval.turnId &&
          fileApproval.itemId !== commandApproval.itemId &&
          fileApproval.approvalId !== commandApproval.approvalId,
        "approval_session_binding_invalid",
      );
      checkpoint = "command_completion";
      await wait(
        () =>
          ofType("turn.completed").length === 2 && select("textarea:enabled"),
        50000,
      );
      const resultFor = (approval, kind, index) => {
        const completion = ofType("turn.completed")[index];
        return events.find(
          (event) =>
            event.type === "activity.updated" &&
            event.activityKind === kind &&
            event.activityStatus === "completed" &&
            event.itemId === approval.itemId &&
            ["sessionId", "threadId", "turnId"].every(
              (field) =>
                event[field] === approval[field] &&
                completion[field] === approval[field],
            ) &&
            approval.seq < event.seq &&
            event.seq < completion.seq,
        );
      };
      const fileResult = resultFor(fileApproval, "file", 0);
      const commandResult = resultFor(commandApproval, "command", 1);
      check(
        ofType("approval.requested").length === 2 &&
          ofType("approval.resolved").length === 2 &&
          ofType("turn.started").length === 2 &&
          fileResult &&
          Array.isArray(fileResult.activityChanges) &&
          fileResult.activityChanges.length === 1 &&
          ["add", "update"].includes(fileResult.activityChanges[0].operation) &&
          fileResult.activityChanges[0].path === "target.txt" &&
          typeof commandResult?.activityCommand === "string" &&
          commandResult?.activityCommand.includes(
            "printf CORAX_APPROVAL_COMMAND_PASSED > command-result.txt",
          ) &&
          commandResult.activityExitCode === 0 &&
          !events.some((event) => /^(run|workflow|plan)\./.test(event.type)),
        "approval_turn_evidence_invalid",
      );
      location.hash = "passed";
      return;
    }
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
      select(".sidebar-settings-button").click();
      await wait(() => select(".settings-page"));
      checkpoint = "channel_platforms";
      select('.settings-section-link[href="#channels"]').click();
      await wait(() => all("#channels .channel-platforms button").length === 4);
      const platforms = all("#channels .channel-platforms button");
      check(platforms.length === 4, "channel_count");
      for (const [index, kind] of [
        "feishu",
        "lark",
        "dingtalk",
        "telegram",
      ].entries()) {
        checkpoint = `channel_${kind}_toggle`;
        platforms[index].click();
        await wait(() =>
          select(
            `#channels [data-kind="${kind}"] .channel-identity [role=switch]`,
          ),
        );
        const toggle = select("#channels .channel-identity [role=switch]");
        check(
          toggle.getAttribute("aria-checked") === "false" &&
            !select(
              "#channels .channel-pair-action, #channels .channel-manual-trigger, #channels .channel-field",
            ),
          "channel_hidden_before_enable",
        );
        checkpoint = `channel_${kind}_fields`;
        toggle.click();
        await wait(() => select(`#${kind}-channel-users`)?.offsetWidth);
        const scan = kind === "feishu" || kind === "lark";
        check(
          Boolean(select("#channels .channel-pair-action")) === scan,
          "channel_pairing_platform",
        );
        if (scan) {
          check(
            !select(`#${kind}-channel-secret`),
            "channel_secret_in_popover",
          );
          checkpoint = `channel_${kind}_credentials`;
          select("#channels .channel-manual-trigger").click();
          await wait(() => select(`#${kind}-channel-secret`)?.offsetWidth);
          check(
            !select(".ui-backdrop") &&
              all("dialog[open]").length === 1 &&
              all(".settings-backdrop").length === 1,
            "channel_single_backdrop",
          );
        }
        check(
          select(`#${kind}-channel-secret`).type === "password" &&
            !select(`#${kind}-channel-secret`).value,
          "channel_secret",
        );
        check(
          select(`#${kind}-channel-users`)?.offsetWidth &&
            select(`#${kind}-channel-groups`)?.offsetWidth,
          "channel_access",
        );

        if (scan) {
          checkpoint = `channel_${kind}_close`;
          select(".channel-modal-close").click();
          await wait(() => !select(".channel-credential-dialog"));
        }
        check(
          select("#channels").scrollWidth <=
            select("#channels").clientWidth + 1,
          "channel_width",
        );
        if (kind === "telegram") {
          checkpoint = `channel_${kind}_validation`;
          select("#channels .channel-save").click();
          await wait(
            () =>
              select("#channels [role=alert]")?.textContent.includes(
                "Bot Token",
              ),
            2500,
            true,
          );
        }
        checkpoint = `channel_${kind}_disable`;
        toggle.click();
        await wait(() => !select("#channels .channel-field"));
      }
      checkpoint = "storage_settings";
      select('.settings-section-link[href="#storage"]').click();
      await wait(() => all("#storage .storage-path").length === 4);
      check(
        !select(".settings-content .scope-label") &&
          all("#storage .storage-path").some((path) =>
            path.textContent.endsWith("history.sqlite"),
          ) &&
          all("#storage .storage-actions button").length === 4,
        "storage_locations_missing",
      );
      await wait(() => select(".storage-clear:enabled"));
      select(".storage-clear").click();
      await wait(() =>
        select("#pref-storageClear [role=status]")?.textContent.includes(
          "已清除",
        ),
      );
      check(select(".storage-clear:disabled"), "storage_cache_not_empty");
      select(".settings-back-button").click();
      await wait(() => !select(".settings-page"));
    }
    // Codex can emit a separate, whitespace-only commentary item before the reply.
    const replies = () =>
      all(".message-assistant .message-body").filter(
        (node) => node.textContent.trim().length > 0,
      );
    const firstPrefix = new Map();
    const seenStreaming = new Set();
    let invalidPending = false;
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
      const log = select(".activity-list")?.textContent ?? "";
      if (
        log.includes("已请求停止") &&
        !log.includes("Codex 已确认中断") &&
        !select(".stop-button:disabled")?.textContent.includes(
          "等待 Codex 停止",
        )
      )
        invalidPending = true;
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
    // Very short replies can arrive entirely within a single WebView paint.
    const streamLength = 120;
    const markers = window.__coraxRestartSmoke
      ? ["CORAX_RESTART_OK"]
      : ["CORAX_FIRST_OK", "CORAX_SECOND_OK"];
    for (const [i, marker] of markers.entries()) {
      await stage(
        window.__coraxRestartSmoke ? "restart" : i ? "second" : "first",
      );
      // Exercise overflow with an actual multiline turn, independent of reply wrapping.
      const gap =
        !window.__coraxRestartSmoke && i === 0 ? "\n".repeat(42) : " ";
      await send(
        `Do not use any tools.${gap}Reply with ${marker} followed by the numbers 1 through ${streamLength} in order, separated by spaces. Nothing else.`,
      );
      checkpoint = `stream_started_${i}`;
      await wait(() => select(".stop-button:enabled"), 25000);
      checkpoint = `stream_completed_${i}`;
      await wait(
        () =>
          ofType("turn.completed").length === i + 1 &&
          select("textarea:enabled"),
        80000,
      );
      const terminal = ofType("turn.completed")[i];
      const outputs = replies();
      const answer = outputs.at(-1);
      check(
        answer?.textContent.trim().split(/\s+/).join(" ") ===
          [
            marker,
            ...Array.from({ length: streamLength }, (_, index) => index + 1),
          ].join(" "),
        "stream_content_mismatch",
      );
      check(seenStreaming.has(outputs.length - 1), "stream_not_rendered");
      check(
        ofType("message.delta").filter(
          (e) => e.turnId === terminal.turnId && e.seq < terminal.seq,
        ).length > 1,
        "stream_events_missing",
      );
      select(".activity-drawer-toggle").click();
      await wait(() => select(".activity-list"));
      check(
        !answer.hasAttribute("aria-live") &&
          select(".activity-list").textContent.includes("回合完成"),
        "terminal_activity_missing",
      );
      select(".activity-drawer-close").click();
      await wait(() => !select(".activity-drawer.is-open"));
    }
    if (!window.__coraxRestartSmoke) {
      for (const width of [320, 768, 1440]) {
        await stage(`width${width}`);
        await stableLayout(width);
        await checkConversationScroll();
      }
      checkpoint = "search_open";
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "f",
          metaKey: true,
          bubbles: true,
        }),
      );
      await wait(() => select(".conversation-search input"));
      checkpoint = "search_matches";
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

      checkpoint = "quick_prompts";
      const promptTrigger = '[aria-controls="quick-prompts"]:enabled';
      await wait(() => select(promptTrigger));
      select(promptTrigger).click();
      await wait(() => select("#quick-prompts"));
      check(
        all("#quick-prompts > button:not(:has(kbd))").length === 3 &&
          select("#quick-prompts > button kbd"),
        "quick_prompts_missing",
      );
      select("#quick-prompts .prompt-popover-heading button").click();

      checkpoint = "project_tree";
      await showThreads();
      const tree = select(".project-row");
      tree.click();
      await wait(() => !select(".project-group .thread-item"));
      tree.click();
      await wait(() => select(".project-group .thread-item[aria-current]"));
      const sidebar = select("#thread-navigation");
      const initialWidth = sidebar.offsetWidth;
      select(".sidebar-resize").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
      await wait(() => sidebar.offsetWidth > initialWidth);
      const resized = sidebar.offsetWidth;
      for (const [name, selector] of [
        ["agents", ".agent-monitor .instance-entry"],
        ["context", ".usage-inspector .context-sources"],
        ["workflow", ".native-flow .native-run"],
        ["implementation", ".implementation-panel"],
        ["activity", ".activity-list"],
      ]) {
        checkpoint = `panel_${name}`;
        select(".panel-toggle").click();
        await wait(() => select(".desk-picker")?.offsetWidth);
        if (select(".desk-picker").getAttribute("aria-expanded") === "false")
          select(".desk-picker").click();
        await wait(() => select(".surface-options")?.offsetWidth);
        select(`.surface-options button[data-panel="${name}"]`).click();
        await wait(() => select(selector)?.offsetWidth);
        if (name === "agents")
          check(all(selector).length === 2, "missing_main_instances");
        if (name === "workflow") {
          const ids = all(selector).map(
            (row) =>
              row
                .querySelector(".native-instance small")
                ?.textContent.split(" · ")[0],
          );
          check(
            ids.length === 2 &&
              new Set(ids).size === 2 &&
              ofType("turn.completed").every((turn) =>
                ids.includes(turn.turnId),
              ),
            "native_workflow_identity",
          );
        }
        if (name === "implementation") {
          select(".implementation-panel > button").click();
          await wait(
            () =>
              ofType("diagram.created").length === 1 &&
              select(".implementation-panel .diagram-version"),
          );
          check(ofType("turn.started").length === 2, "unexpected_report_turn");
        }
        select(".activity-drawer-close").click();
        await wait(() => !select(".activity-drawer.is-open"));
      }
      checkpoint = "settings_navigation";
      select(".sidebar-settings-button").click();
      await wait(() => select(".settings-page"));
      check(
        select(".settings-navigation") &&
          select(".settings-toolbar") &&
          select(".settings-search") &&
          select(".settings-content"),
        "settings_columns_missing",
      );
      check(
        select(".settings-navigation").offsetWidth === 240 &&
          sidebar.offsetWidth === resized &&
          select(".settings-page").matches("[data-open]"),
        "settings_sidebar_or_workbench_width_changed",
      );
      const searchSettings = select(".settings-search input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(searchSettings, "外观");
      searchSettings.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(
        () =>
          all(".settings-section-link").length === 1 &&
          select('.settings-section-link[href="#appearance"]'),
      );
      searchSettings.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await wait(() => select('.settings-section-link[href="#providers"]'));
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(searchSettings, "字号");
      searchSettings.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(() => all(".settings-section-link").length === 4);
      select('.settings-section-link[href="#pref-codeSize"]').click();
      await wait(
        () => document.activeElement === select("#pref-codeSize input"),
      );
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(searchSettings, "桌面通知");
      searchSettings.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(
        () =>
          all(".settings-section-link").length === 1 &&
          select('.settings-section-link[href="#notifications"]'),
      );
      select('.settings-section-link[href="#notifications"]').click();
      await wait(
        () =>
          select("#notifications") &&
          select("#pref-desktopNotices") &&
          select(".scope-label span")?.textContent === "此设备上的 Corax",
      );
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(searchSettings, "编辑器与模型显示");
      searchSettings.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(
        () =>
          all(".settings-section-link").length === 1 &&
          select('.settings-section-link[href="#studio"]'),
      );
      select('.settings-section-link[href="#studio"]').click();
      await wait(
        () =>
          select("#studio") &&
          select("#pref-studioEditor") &&
          select(".scope-label span")?.textContent === "此设备上的 Corax",
      );
      searchSettings.value = "";
      searchSettings.dispatchEvent(new Event("input", { bubbles: true }));
      checkpoint = "providers";
      select('.settings-section-link[href="#providers"]').click();
      await wait(() => select("#providers .provider-add:enabled"));
      select("#providers .provider-add").click();
      await wait(() => select(".provider-modal input[name=key]"));
      check(
        select(".provider-modal input[name=key]").type === "password" &&
          select(".provider-modal input[name=baseUrl]") &&
          select(".provider-modal input[name=name]"),
        "provider_fields_missing",
      );
      select(".provider-modal input[name=name]").value = "Local";
      select(".provider-modal input[name=baseUrl]").value =
        "http://remote.invalid/v1";
      select(".provider-modal input[name=key]").value = crypto.randomUUID();
      select(".provider-modal form button[type=submit]").click();
      await wait(() => select(".provider-modal form [role=alert]"));
      select(".provider-modal form .provider-quiet").click();
      await wait(() => !select(".provider-modal input[name=key]"));
      select('.settings-section-link[href="#roles"]').click();
      checkpoint = "planner_options";
      await wait(
        () =>
          Number(select("#planner .ui-select:enabled")?.dataset.optionCount) >
          1,
      );
      const planner = select("#planner .ui-select");
      check(
        planner && !planner.value && Number(planner.dataset.optionCount) > 1,
        "planner_options_missing",
      );
      for (const value of [(await dropdown(planner))[1].value, ""]) {
        await dropdown(planner, value);
        await wait(
          () =>
            planner.value === value &&
            select("#planner .ui-select:enabled") &&
            select("#roles [role=status]"),
        );
      }
      checkpoint = "executor";
      const executor = select("#executor .ui-select");
      check(
        executor &&
          executor.value === "" &&
          Number(executor.dataset.optionCount) >= 3,
        "executor_options_missing",
      );
      for (const value of [(await dropdown(executor))[1].value, ""]) {
        await dropdown(executor, value);
        await wait(
          () =>
            executor.value === value &&
            select("#executor .ui-select:enabled") &&
            select("#roles [role=status]"),
        );
      }
      checkpoint = "memory";
      select('.settings-section-link[href="#memory"]').click();
      await wait(() => select("#memory form button[type=submit]:enabled"));
      for (const [input, value] of [
        [select("#memory form > input[required]"), "language"],
        [select("#memory .memory-value"), "中文"],
      ]) {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      checkpoint = "memory_propose";
      await wait(() => select("#memory form button[type=submit]:enabled"));
      select("#memory form button[type=submit]").click();
      await wait(() =>
        select("#memory article small")?.textContent.includes("用户输入"),
      );
      const memoryAction = async (label) => {
        const button = () =>
          all("#memory article button:enabled").find(
            (item) => item.textContent === label,
          );
        await wait(button);
        button().click();
      };
      checkpoint = "memory_confirm";
      await memoryAction("确认");
      await wait(() =>
        select("#memory article")?.textContent.includes("生效中"),
      );
      checkpoint = "memory_revoke";
      await memoryAction("撤销");
      await wait(() =>
        select("#memory article")?.textContent.includes("已撤销"),
      );
      checkpoint = "memory_delete";
      await memoryAction("删除");
      await wait(() => !select("#memory article"));
      checkpoint = "extensions";
      select('.settings-section-link[href="#skills"]').click();
      await wait(() => select("#skills"));
      await wait(() => select('#skills [role="switch"]'));
      const skillSwitch = select('#skills [role="switch"]');
      skillSwitch.click();
      await wait(() => skillSwitch.getAttribute("aria-checked") === "true");
      select('.settings-section-link[href="#mcp"]').click();
      await wait(() => select("#mcp"));
      const mcpSwitch = select('#mcp [role="switch"]');
      mcpSwitch.click();
      await wait(() => mcpSwitch.getAttribute("aria-checked") === "true");
      await wait(() =>
        all("#mcp button:enabled").some((x) => x.textContent === "检查连接"),
      );
      all("#mcp button:enabled")
        .find((x) => x.textContent === "检查连接")
        .click();
      await wait(
        () =>
          select('#mcp [role="status"]')?.textContent.includes("连接成功") ||
          select('#mcp [role="alert"]'),
      );
      select('.settings-section-link[href="#skills"]').click();
      await wait(() => select("#skills"));
      const remove = all("#skills button:enabled").find(
        (x) => x.textContent === "预览卸载",
      );
      if (remove) {
        remove.click();
        await wait(
          () =>
            select('#skills [role="status"]')?.textContent.includes(
              "保留历史",
            ) || select('#skills [role="alert"]'),
        );
      }
      checkpoint = "preferences";
      select('.settings-section-link[href="#general"]').click();
      await wait(() => select("#general .language-option"));
      const languageOptions = all(".language-option");
      languageOptions[1].click();
      await wait(() => document.documentElement.lang === "en-US");
      select('.settings-section-link[href="#providers"]').click();
      await wait(
        () => select("#providers h2")?.textContent === "Model providers",
      );
      select('.settings-section-link[href="#roles"]').click();
      await wait(() => select("#roles h2")?.textContent === "Model assignment");
      select('.settings-section-link[href="#general"]').click();
      await wait(() => select("#general .language-option"));
      all("#general .language-option")[0].click();
      await wait(() => document.documentElement.lang === "zh-CN");
      select('.settings-section-link[href="#appearance"]').click();
      await wait(() => select("#appearance .theme-option"));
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
      const chatWidth = select("#pref-chatWidth .ui-select");
      const originalWidth = select(".composer-dock").offsetWidth;
      await dropdown(chatWidth, "compact");
      await wait(() => select(".composer-dock").offsetWidth < originalWidth);
      const accent = () =>
        getComputedStyle(select(".composer-send")).backgroundColor;
      const initialAccent = accent();
      select('.palette-option[data-palette="forest"]').click();
      await wait(() => accent() !== initialAccent);
      select("#pref-codeWrap [role=switch]").click();
      await wait(
        () =>
          getComputedStyle(select(".type-preview pre")).whiteSpace === "pre",
      );
      select(".appearance-reset-row button").click();
      await wait(
        () =>
          select(".composer-dock").offsetWidth === originalWidth &&
          accent() === initialAccent &&
          getComputedStyle(select(".type-preview pre")).whiteSpace ===
            "pre-wrap",
      );
      select(".settings-back-button").click();
      checkpoint = "drawer";
      await wait(() => !select(".settings-page"));

      check(
        select(".permission-control .composer-mode")?.title.includes(
          "修改文件",
        ) &&
          select(".permission-control .composer-mode")?.title.includes(
            "未受信任",
          ),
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
      await historyChecks.runContexts();
      select(".activity-drawer-toggle").click();
      await wait(() => !select(".activity-drawer.is-open"));
      await stage("stopping");
      select(".activity-drawer-toggle").click();
      await wait(() => select(".activity-list"));
      await send(
        "Without using tools, write 300 numbered sentences about trees, one per line.",
      );
      // Interrupt a streaming reply, not the short interval between the Runner's
      // start acknowledgement and the model actually beginning generation.
      checkpoint = "stop_streaming";
      await wait(
        () =>
          select(".stop-button:enabled") &&
          select(
            '.message-assistant .message-body[aria-live="polite"]',
          )?.textContent.trim(),
        45000,
      );
      select(".stop-button").click();
      checkpoint = "stop_request";
      await wait(() => ofType("turn.interrupt_requested").length === 1);
      checkpoint = "stop_confirm";
      await wait(
        () =>
          select(".activity-list")?.textContent.includes("已请求停止") &&
          select(".activity-list")?.textContent.includes("Codex 已确认中断") &&
          ofType("turn.interrupted").length === 1 &&
          select("textarea:enabled"),
        25000,
      );
      const request = ofType("turn.interrupt_requested")[0];
      const stopped = ofType("turn.interrupted")[0];
      check(
        !invalidPending &&
          request.turnId === stopped.turnId &&
          request.seq < stopped.seq &&
          ofType("turn.failed").length === 0,
        "stop_order_invalid",
      );

      select(".activity-drawer-close").click();
      await wait(() => !select(".activity-drawer.is-open"));
      await stage("approval");
      await requestFile();
      checkpoint = "approval_pending";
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
      checkpoint = "approval_preferences";
      await showThreads();
      select(".sidebar-settings-button").click();
      checkpoint = "approval_settings_en";
      await wait(() => select(".settings-page #general .language-option"));
      all(".language-option")[1].click();
      checkpoint = "approval_switch_en";
      await wait(() => document.documentElement.lang === "en-US");
      select(".settings-back-button").click();
      checkpoint = "approval_actions_en";
      await wait(() => !select(".settings-page"));
      check(
        select(".approval-card.is-pending") &&
          select(".permission-control .composer-mode")?.title.includes(
            "untrusted commands",
          ),
        "approval_lost_after_reconnect",
      );
      await wait(
        () =>
          select(".approval-action-decline")?.textContent.includes("Decline") &&
          select(".approval-action-cancel")?.textContent.includes(
            "Cancel turn",
          ),
      );
      checkpoint = "approval_settings_zh";
      await showThreads();
      select(".sidebar-settings-button").click();
      await wait(() => select(".settings-page #general .language-option"));
      all(".language-option")[0].click();
      checkpoint = "approval_switch_zh";
      await wait(() => document.documentElement.lang === "zh-CN");
      select(".settings-back-button").click();
      checkpoint = "approval_actions_zh";
      await wait(() =>
        select(".approval-action-decline")?.textContent.includes("拒绝"),
      );
      check(
        select(".approval-action-decline:enabled") &&
          select(".approval-action-cancel:enabled") &&
          !!select(".approval-action-allow:enabled") ===
            ofType("approval.requested")[0].canAccept,
        "approval_actions_missing",
      );
      select(".approval-action-decline").click();
      checkpoint = "approval_decline_completed";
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
        checkpoint = "new_thread";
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
          select(".activity-drawer-toggle").click();
          await wait(() => select(".history-details"));
          await historyChecks.summary(false);
          select(".activity-drawer-close").click();
          await wait(() => !select(".activity-drawer.is-open"));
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
    location.hash = `failed:${/^[a-z0-9_]{1,128}$/.test(message) ? message : "smoke_failed"}`;
  } finally {
    observer?.disconnect();
    socket?.close();
  }
})();
