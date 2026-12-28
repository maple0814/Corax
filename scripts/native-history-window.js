// Only embedded in the debug smoke window. Delay one real result, never issue a command here.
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
  const frame = (count = 1) =>
    new Promise((resolve) => {
      const fallback = setTimeout(() => {
        cancelAnimationFrame(id);
        resolve();
      }, 100);
      function next() {
        if (--count > 0) id = requestAnimationFrame(next);
        else {
          clearTimeout(fallback);
          resolve();
        }
      }
      let id = requestAnimationFrame(next);
    });
  const send = WebSocket.prototype.send;
  const check = (ok, reason) => {
    if (!ok) throw new Error(reason);
  };
  // This probe tests DOM state, not paint latency. Recheck on the commit or
  // native acknowledgement itself; a covered WebView can throttle both timers
  // and frame callbacks. Keep a bounded poll for non-DOM predicates.
  const fixture = new EventTarget();
  const committed = () => fixture.dispatchEvent(new Event("commit"));
  const change = () =>
    new Promise((resolve) => {
      const observer = new MutationObserver(done);
      const timer = setTimeout(done, 100);
      const animation = requestAnimationFrame(done);
      function done() {
        observer.disconnect();
        fixture.removeEventListener("commit", done);
        removeEventListener("hashchange", done);
        clearTimeout(timer);
        cancelAnimationFrame(animation);
        resolve();
      }
      addEventListener("hashchange", done);
      fixture.addEventListener("commit", done);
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
  const bounded = async (name, operation, ms = 25000) => {
    let timer;
    try {
      return await Promise.race([
        operation(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout_" + name)), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  const stage = async (name) => {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  };
  const launch = () => one(".native-history:not(.main-agent) > button:enabled");
  const dialog = () => one("dialog.workbench-dialog[open]");
  const close = () => dialog().querySelector("header button").click();
  const messages = () =>
    all(".message-assistant .message-body").map((el) => el.textContent);
  const events = [];
  const requests = [];
  const matching = (type) => requests.filter((c) => c.type === type);
  const of = (type) => events.filter((e) => e.type === type);
  let first, release, original, socket, delayedModel;
  let checkpoint = "loading";
  try {
    location.hash = "ack-loading";
    await wait(
      "ready",
      () =>
        launch() &&
        one("textarea:enabled") &&
        one(".connection-state.is-ready"),
      25000,
    );
    await stage("ready");
    WebSocket.prototype.send = function (raw) {
      if (this.url !== "ws://127.0.0.1:4310/ws" || typeof raw !== "string")
        return send.call(this, raw);
      const req = JSON.parse(raw);
      requests.push(req.command);
      if (req.command?.type === "history.native" && !first) {
        first = req.requestId;
        socket = { connection: this };
        original = this.onmessage;
        this.onmessage = function (message) {
          const m = JSON.parse(message.data);
          if (m.kind === "event") events.push(m.event);
          if (
            m.kind === "result" &&
            m.nativeSelection?.effort === "high" &&
            of("turn.completed").length === 7 &&
            !delayedModel
          ) {
            delayedModel = () => original.call(this, message);
            return;
          }
          if (m.kind === "result" && m.requestId === first) {
            release = () => original.call(this, message);
            return;
          }
          return original.call(this, message);
        };
      }
      return send.call(this, raw);
    };
    checkpoint = "monitor_interventions";
    const beforeMonitor = requests.length;
    const { verifyInterventions } = await import("/test/monitor-window.ts");
    await bounded("monitor_interventions", () =>
      verifyInterventions(() => frame(2), "unsupported-message"),
    );
    check(requests.length === beforeMonitor, "monitor_interventions_dispatch");
    await stage("monitor");
    const { verifyModalFocus, verifyModalReturn } =
      await import("/test/modal-focus-window.ts");
    await verifyModalReturn(wait, frame);
    check(
      !matching("turn.send").length && !matching("history.native").length,
      "modal_dispatch",
    );
    launch().click();
    await wait("held", () => release && dialog()?.querySelector("progress"));
    await verifyModalFocus("native", dialog(), frame);
    close();
    await wait("ready_again", () => launch() && !dialog());
    launch().click();
    await wait("cutoff", () =>
      dialog()
        ?.querySelector('[role="status"]')
        ?.textContent.includes("扫描上限"),
    );
    release();
    await frame();
    await frame();
    check(
      !dialog().textContent.includes("没有可导入") &&
        !dialog().textContent.includes("STALE_TITLE") &&
        !one(".native-record") &&
        dialog().textContent.includes("扫描上限"),
      "stale_or_empty",
    );
    close();
    await stage("first");
    async function select(title, round, answers) {
      await wait("launcher", () => launch() && !dialog());
      check(!one(".native-current"), "unexpected_resume_control");
      launch().click();
      await wait("preview", () => one(".native-record:enabled"));
      check(
        dialog().getAttribute("aria-label") === "导入 Codex 历史" &&
          !matching("history.native").at(-1).sessionId &&
          matching("history.import").length === (round === 1 ? 0 : round) &&
          !matching("turn.send").length,
        "external_import_scope",
      );
      if (round === 1) {
        check(
          one(".native-record").textContent.includes("待重新核对"),
          "unchanged_title",
        );
        one(".native-record").click();
        await wait("changed_title", () =>
          dialog()
            ?.querySelector('[role="alert"]')
            ?.textContent.includes("原生记录有变化"),
        );
        const refresh = [...dialog().querySelectorAll("button:enabled")].find(
          (b) => b.textContent === "刷新原生历史列表",
        );
        check(
          refresh &&
            !one(".native-record") &&
            !one(".thread-item") &&
            !of("history.imported").length &&
            !matching("session.open").length &&
            !matching("turn.send").length,
          "stale_import",
        );
        refresh.click();
        await wait("fresh_preview", () => one(".native-record:enabled"));
      }
      check(
        all(".native-record").length === 1 &&
          one(".native-record").textContent.includes(title),
        "preview_scope",
      );
      const seconds =
        round >= 4 ? 1770000002 : round >= 3 ? 1770000001 : 1770000000;
      const stamp = new Intl.DateTimeFormat("zh-CN", {
        dateStyle: "medium",
        timeStyle: "short",
        hourCycle: new Intl.DateTimeFormat(undefined, {
          hour: "numeric",
        }).resolvedOptions().hourCycle,
      }).format(new Date(seconds * 1000));
      check(
        one(".native-record small").textContent === stamp,
        "native_time_format",
      );
      one(".native-record").click();
      await wait(
        "loaded",
        () =>
          !dialog() &&
          launch() &&
          matching("session.open").length === round &&
          messages().length === answers &&
          all(".thread-item").length === 1,
      );
      check(
        one('.thread-item[aria-current="page"] strong')?.textContent ===
          `${title} · 对话 1` &&
          one(".workspace-breadcrumb strong")?.title === `${title} · 对话 1`,
        "import_title_scope",
      );
      check(
        all(".message-origin").length === 2 + answers &&
          all(".message-block").every(
            (row) =>
              row.querySelector(".message-label .message-origin")
                ?.textContent === "从 Codex 历史导入" &&
              !row.querySelector(
                ".message-body .message-origin, .message-delivery, .compact-status",
              ),
          ),
        "history_origin",
      );
      check(
        all(".message-user").length === 2 &&
          all(".message-user")[1].textContent.includes("核对重复回调") &&
          !/PRIVATE_|FAILED_ANSWER/.test(
            JSON.stringify(of("history.imported")),
          ) &&
          messages()[0] === "已记录初始约束" &&
          !/PRIVATE_|FAILED_ANSWER|OTHER_PROJECT|UNRELATED_CHILD/.test(
            document.body.textContent,
          ),
        "message_scope",
      );
      check(
        one(".native-history:not(.main-agent)").textContent.includes(
          "裁剪或脱敏",
        ),
        "missing_excerpt_notice",
      );
      const storage = one(".native-history:not(.main-agent) > span[title]");
      check(
        storage?.textContent === "Corax 本地对话" &&
          storage.title ===
            "对话保存在项目 workspace 下，续聊使用本组历史和当前所选模型。" &&
          !one(".native-storage, .native-current"),
        "import_storage",
      );
      const opened = matching("session.open").at(-1);
      check(
        !matching("history.import").at(-1).sessionId &&
          opened.historySource === "corax" &&
          opened.sessionId === of("history.imported")[0].sessionId &&
          !matching("session.create").length &&
          !matching("turn.send").length,
        "local_import_identity",
      );
      if (round >= 3)
        check(
          one("textarea")?.value === "CORAX_HISTORY_F1",
          "current_history_draft",
        );
    }
    await select("支付回调", 1, 1);
    const { verifyImportedText } =
      await import("/test/imported-text-window.ts");
    await verifyImportedText(wait);
    check(!matching("turn.send").length, "history_text_sent");
    await select("外部已改名", 2, 1);
    check(of("history.imported").length === 1, "duplicate_import");
    await stage("second");
    await wait("pending_draft", () => one("textarea:enabled"));
    const pending = one("textarea:enabled");
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(pending, "CORAX_HISTORY_F1");
    pending.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("draft_ready", () => one(".send-button[type=submit]:enabled"));
    await select("外部已改名", 3, 2);
    check(
      messages()[1] === "新增外部回执" &&
        of("history.imported").length === 2 &&
        matching("turn.send").length === 0,
      "increment",
    );
    await select("外部已改名", 4, 2);
    await select("外部已改名", 5, 2);
    const maintenance = of("history.imported").at(-1);
    check(
      of("history.imported").length === 3 &&
        maintenance.payload.head === "external-maintenance" &&
        maintenance.payload.truncated === true &&
        maintenance.payload.messages.length === 0 &&
        messages()[1] === "新增外部回执" &&
        !one(".compact-status") &&
        !of("turn.started").length &&
        !of("agent.observed").length &&
        !matching("turn.send").length,
      "maintenance_import",
    );
    await stage("restart");
    await wait("follow_input", () => one("textarea:enabled"));
    const model = () =>
      one(".model-picker-button")?.getAttribute("aria-label") ?? "";
    const picker = () => one(".model-picker-button:enabled");
    const active = () =>
      model().includes("Fixture B · fixture-text")
        ? remote
        : model().includes("Codex · fixture-main")
          ? "codex"
          : undefined;
    let remote;
    const selectMain = async (target) => {
      await wait("model_picker", picker);
      picker().click();
      await wait(
        "configured_models",
        () =>
          one('.model-picker-option[title="fixture-main"]') &&
          one('.model-picker-option[title^="remote:"]'),
      );
      const api = one('.model-picker-option[title^="remote:"]');
      remote ??= api.title;
      check(
        api.title === remote &&
          api.textContent.includes("Fixture B · fixture-text"),
        "provider",
      );
      const option =
        target === "codex"
          ? one('.model-picker-option[title="fixture-main"]')
          : api;
      check(target === "codex" || target === remote, "selection_invalid");
      option.click();
      try {
        await wait(
          "model_selected",
          () => active() === target && !one(".model-picker-menu"),
        );
      } catch {
        throw Error(
          [
            "model_selected",
            active() === target ? "matched" : "wrong",
            one(".model-picker-menu") ? "mounted" : "gone",
            picker()?.getAttribute("aria-expanded") === "false"
              ? "closed"
              : "open",
            document.hidden ? "hidden" : "visible",
          ].join("_"),
        );
      }
    };
    check(!model().includes("fixture"), "catalog_before_choice");
    await selectMain("codex");
    check(
      model().includes("medium") && model().includes("下次发送时使用"),
      "first_model_choice",
    );
    const field = one("textarea:enabled");
    check(field.value === "CORAX_HISTORY_F1", "draft_after_refresh");
    await wait("submit", () => one(".send-button[type=submit]:enabled"));
    await wait("native_mode", () => one(".native-plan-trigger:enabled"));
    one(".native-plan-trigger").click();
    await wait(
      "select_plan",
      () =>
        field.value === "/plan CORAX_HISTORY_F1" &&
        one(".plan-trigger:disabled"),
    );
    one(".send-button[type=submit]").click();
    await wait(
      "follow_up",
      () =>
        messages().at(-1) === "本地同组续聊成功" &&
        of("turn.completed").length === 1 &&
        one(".connection-state.is-ready"),
    );
    check(
      all(".message-origin").length === 4 &&
        all(".message-block").length === 6 &&
        all(".message-block")
          .slice(-2)
          .every((row) => !row.querySelector(".message-origin")),
      "history_followup_origin",
    );
    check(
      matching("history.native").length === 8 &&
        matching("history.import").length === 6 &&
        matching("history.import").every(
          (c) => c.preview?.nativeId === c.nativeId,
        ) &&
        matching("history.import")
          .map((c) => c.preview.title)
          .join("/") ===
          "待重新核对/支付回调/外部已改名/外部已改名/外部已改名/外部已改名" &&
        matching("history.import")[3].preview.updatedAt === 1770000001 &&
        matching("history.import").at(-1).preview.updatedAt === 1770000002 &&
        [...matching("history.native"), ...matching("history.import")].every(
          (c) => c.instanceId === `codex:${"f1".repeat(16)}`,
        ),
      "missing_scope",
    );
    const follow = of("turn.started")[0];
    check(
      !matching("session.create").length && matching("turn.send").length === 1,
      "follow_dispatch_count",
    );
    check(
      of("turn.started").length === 1 &&
        follow.turnId === "follow" &&
        of("turn.completed")[0].turnId === follow.turnId,
      "follow_turn_identity",
    );
    check(
      follow.payload.nativeThread === "local-first" &&
        matching("turn.send")[0].historySource === "corax" &&
        matching("turn.send")[0].selection?.id === "fixture-main" &&
        matching("turn.send")[0].selection.effort === "medium",
      "follow_native_id",
    );
    check(follow.payload.nativeMode === "plan", "follow_native_mode");
    check(follow.payload.model === "fixture-main", "follow_native_model");
    check(
      !of("message.delta").some((e) =>
        e.payload.delta.includes("STALE_ANSWER"),
      ),
      "follow_stale_delta",
    );
    check(
      of("session.status").filter((e) => e.payload.reason === "native_resumed")
        .length === 0,
      "follow_resume_count",
    );
    check(
      new Set(events.map((e) => e.sessionId)).size === 1 &&
        new Set(events.map((e) => e.threadId)).size === 1 &&
        matching("turn.send")[0].sessionId === follow.sessionId,
      "follow_group_identity",
    );
    check(!one(".plan-sheet"), "follow_unexpected_plan");
    check(all(".thread-item").length === 1, "follow_group_rows");
    check(messages().length === 3, "follow_answer_count");
    check(!one(".native-current"), "follow_resume_action");
    await wait(
      "local_model",
      () =>
        active() === "codex" &&
        model().includes("当前对话模型") &&
        model().includes("medium"),
    );
    const edit = async (text) => {
      await wait("editable", () => one("textarea:enabled"));
      const box = one("textarea:enabled");
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(box, text);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      await frame();
    };
    const submit = () => one(".send-button[type=submit]:enabled");
    const lang = async (index, code) => {
      one(".sidebar-settings-button").click();
      await wait("permission_general", () => one('a[href="#general"]'));
      one('a[href="#general"]').click();
      await wait(
        "permission_options",
        () => all("#general .language-option").length === 2,
      );
      all("#general .language-option")[index].click();
      await wait(
        "permission_lang",
        () => document.documentElement.lang === code,
      );
      one(".settings-back-button").click();
      await wait(
        "permission_back",
        () => !one(".settings-page") && one("textarea:enabled"),
      );
    };
    const permissions = async (english) => {
      const mode = one(".composer-mode");
      const hint = one(".main-agent > span");
      const remove = one(".native-plan-trigger:enabled");
      check(
        active() === remote &&
          one("textarea:enabled").getAttribute("aria-label") ===
            (english ? "Message the text agent" : "给文本 Agent 发消息") &&
          mode.getAttribute("aria-label") ===
            (english ? "No workspace access" : "无工作区访问权限") &&
          mode.title.includes(
            english ? "cannot directly read" : "不能直接读取",
          ) &&
          hint.title === hint.textContent &&
          hint.title.includes(
            english ? "Text only by default" : "默认仅文本",
          ) &&
          picker() &&
          !one(".effort-bars, .effort-label") &&
          !submit() &&
          one(".plan-trigger:disabled") &&
          remove?.textContent === (english ? "Remove /plan" : "移除 /plan") &&
          !remove.hasAttribute("aria-pressed") &&
          remove.title === remove.getAttribute("aria-label") &&
          remove.title.includes(english ? "unavailable" : "不支持") &&
          one(".composer-routing").textContent.includes(
            english ? "does not support" : "不支持",
          ),
        "text_capabilities",
      );
      mode.click();
      await wait(
        "text_detail",
        () => one(".permission-menu p")?.textContent === mode.title,
      );
      check(
        !one(".native-capabilities") &&
          !one(".permission-menu").textContent.includes("0.177.4"),
        "text_native_profile",
      );
      await wait(
        "text_open",
        () => mode.getAttribute("aria-expanded") === "true",
      );
      mode.click();
      await wait("text_close", () => !one(".permission-menu"));
    };
    const retained = "CORAX_TRANSFER_F1";
    const quickTrigger = () => one('[aria-controls="quick-prompts"]');
    const waitQuickClose = async () => {
      try {
        await wait(
          "quick_close",
          () =>
            !one("#quick-prompts") &&
            quickTrigger()?.getAttribute("aria-expanded") === "false",
        );
      } catch {
        const popup = one("#quick-prompts");
        const style = popup && getComputedStyle(popup);
        throw Error(
          [
            "quick_close",
            quickTrigger()?.getAttribute("aria-expanded") === "false"
              ? "closed"
              : "open",
            !popup
              ? "gone"
              : popup.hasAttribute("data-closed")
                ? "exit"
                : "mounted",
            popup?.hasAttribute("data-ending-style") ? "ending" : "idle",
            popup?.hidden ||
            style?.display === "none" ||
            style?.visibility === "hidden"
              ? "concealed"
              : "shown",
            document.hidden ? "hidden" : "visible",
            document.hasFocus() ? "focused" : "blurred",
            popup?.contains(document.activeElement) ? "inside" : "outside",
          ].join("_"),
        );
      }
    };
    const beforeQuick = model();
    quickTrigger().focus();
    quickTrigger().click();
    await wait(
      "quick_empty",
      () => all("#quick-prompts > button:not(:has(kbd)):enabled").length === 3,
    );
    await edit(retained);
    const guardedPrompts =
      all("#quick-prompts > button:not(:has(kbd)):disabled").length === 3 &&
      one('#quick-prompts [role="status"]')?.textContent.includes("草稿");
    check(guardedPrompts, "quick_prompt_occupied");
    one("#quick-prompts > button").click();
    one("#quick-prompts .prompt-popover-heading button").click();
    await waitQuickClose();
    quickTrigger().focus();
    quickTrigger().click();
    await wait(
      "quick_reopen",
      () =>
        all("#quick-prompts > button:not(:has(kbd)):disabled").length === 3 &&
        quickTrigger()?.getAttribute("aria-expanded") === "true",
    );
    const closeQuick = one("#quick-prompts .prompt-popover-heading button");
    closeQuick.focus();
    closeQuick.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await waitQuickClose();
    await wait("quick_focus", () => document.activeElement === quickTrigger());
    check(
      one("textarea").value === retained &&
        model() === beforeQuick &&
        matching("turn.send").length === 1 &&
        !matching("agent.handoff").length,
      "quick_overwrite",
    );
    one(".native-plan-trigger:enabled").click();
    await wait(
      "text_plan_draft",
      () => one("textarea").value === "/plan " + retained,
    );
    await selectMain(remote);
    await permissions(false);
    await lang(1, "en-US");
    await permissions(true);
    await edit("/resume earlier");
    check(
      !submit() &&
        one(".composer-routing")?.textContent.includes("as text") &&
        one(".composer-routing")?.textContent.includes("> "),
      "unknown_text_command",
    );
    one("textarea").form.requestSubmit();
    await frame();
    check(
      one("textarea").value === "/resume earlier" &&
        !matching("agent.handoff").length &&
        matching("turn.send").length === 1 &&
        !dialog(),
      "unknown_text_handoff",
    );
    await edit("> /resume earlier");
    check(submit(), "quoted_text_command");
    await edit("/plan " + retained);
    await selectMain("codex");
    check(
      model().includes("Use on next send") &&
        model().includes("fixture-main") &&
        model().includes("medium"),
      "native_model_english",
    );
    one(".composer-mode").click();
    await wait("profile_history", () => one(".native-capabilities"));
    const capabilities = one(".native-capabilities").textContent;
    check(
      capabilities.includes("Codex · 0.177.4") &&
        capabilities.includes("Native Plan") &&
        capabilities.includes("Import Codex history") &&
        !capabilities.includes("Attempt native thread resume") &&
        !capabilities.includes("allow a request once") &&
        one(".permission-control .composer-mode").title.includes(
          "cannot edit workspace files",
        ) &&
        !capabilities.includes("codex:") &&
        one("textarea").value === "/plan " + retained,
      "wrong_history_profile",
    );
    await selectMain(remote);
    check(!one(".permission-menu"), "profile_carry_over");
    await lang(0, "zh-CN");
    one(".native-plan-trigger:enabled").click();
    await wait(
      "text_remove_plan",
      () =>
        !one(".native-plan-trigger") &&
        one("textarea").value === retained &&
        submit(),
    );
    await edit("/skill review");
    check(
      !submit() && one(".composer-routing")?.textContent.includes("不支持"),
      "text_skill",
    );
    await edit("@codex @executor check");
    check(
      !submit() &&
        one(".composer-routing")?.textContent.includes("指定一个执行者"),
      "invalid_target",
    );
    one(".composer-surface").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await edit(retained);
    await selectMain("codex");
    check(
      one(".native-plan-trigger:enabled")?.title.includes("Codex") &&
        one(".composer-mode").title.includes("Codex") &&
        one("textarea").getAttribute("aria-label") === "给 Codex 发消息" &&
        one("textarea").value === retained &&
        !dialog() &&
        !matching("agent.handoff").length &&
        matching("turn.send").length === 1 &&
        !of("plan.revised").length,
      "text_unexpected_dispatch",
    );
    async function review(target, draft) {
      if (active() !== target) await selectMain(target);
      if (target !== "codex") check(!one(".native-plan-trigger"), "text_mode");
      await wait("editable", () => one("textarea:enabled"));
      const box = one("textarea:enabled");
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(box, draft);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      await wait("can_send", () => one(".send-button[type=submit]:enabled"));
      one(".send-button[type=submit]").click();
      await wait("handoff", () => dialog()?.querySelector("pre"));
      await verifyModalFocus("handoff", dialog(), frame);
      const body = dialog()?.querySelector("pre").textContent;
      if (target === "codex")
        check(
          body.includes("文本实例已接收") &&
            body.includes("已记录初始约束") &&
            body.includes("核对重复回调") &&
            body.includes("本地同组续聊成功") &&
            body.includes("CORAX_HISTORY_F1") &&
            !/PRIVATE_|FAILED_ANSWER/.test(body) &&
            body.split("CORAX_TRANSFER_F1").length === 3,
          "return_history",
        );
      else
        check(
          body.includes("本地同组续聊成功") &&
            body.includes("核对重复回调") &&
            !/PRIVATE_|FAILED_ANSWER/.test(body) &&
            body.split("CORAX_TRANSFER_F1").length ===
              1 + of("turn.failed").length,
          of("turn.failed").length
            ? "remote_retry_history"
            : "remote_first_history",
        );
      const buttons = [...dialog().querySelectorAll("button")];
      check(buttons.length === (target === "codex" ? 2 : 3), "handoff_buttons");
      if (target !== "codex")
        check(
          buttons[1].textContent === "确认并发送" &&
            buttons[2].textContent.includes("仅本次") &&
            dialog().textContent.includes("均可能计费"),
          "tool_scope",
        );
      return buttons;
    }
    const draft = "CORAX_TRANSFER_F1";
    const reselect = async (before, english) => {
      const notice = one(".main-agent .handoff-return");
      const button = notice?.querySelector("button:enabled");
      check(
        notice?.getClientRects().length &&
          notice
            .querySelector('[role="status"]')
            ?.textContent.includes(
              english ? "Current recipient: Codex" : "当前接收方：Codex",
            ) &&
          button?.textContent.includes(english ? "Select again" : "重新选择") &&
          button.textContent.includes("fixture") &&
          !notice.textContent.includes(draft),
        "handoff_return_missing",
      );
      button.click();
      await wait(
        "handoff_reselected",
        () => active() === remote && !one(".handoff-return"),
      );
      check(
        matching("agent.handoff").length === before &&
          matching("turn.send").length === before &&
          !dialog() &&
          one("textarea").value === draft,
        "handoff_reselect_sent",
      );
    };
    (await review(remote, draft))[0].click();
    await wait(
      "cancelled",
      () =>
        !dialog() &&
        active() === "codex" &&
        one("textarea:enabled")?.value === draft,
    );
    check(matching("turn.send").length === 1, "sent_after_cancel");
    await reselect(1, false);
    (await review(remote, draft))[1].click();
    await wait(
      "offline",
      () =>
        of("turn.failed").length === 1 &&
        active() === "codex" &&
        one("textarea:enabled")?.value === draft &&
        one(".error-banner")?.textContent.includes("无法连接提供方"),
    );
    check(
      matching("turn.send").length === 2 &&
        !matching("turn.send").at(-1).handoffTool &&
        of("turn.failed")[0].payload.code === "provider_network",
      "auto_retry",
    );
    await lang(1, "en-US");
    await reselect(2, true);
    await lang(0, "zh-CN");
    (await review(remote, draft))[2].click();
    await wait(
      "retry_success",
      () =>
        !dialog() &&
        one("textarea:enabled")?.value === "" &&
        active() === remote &&
        messages().at(-1) === "文本实例已接收",
    );
    const authorized = matching("turn.send").at(-1);
    const reads = of("item.completed").filter(
      (e) => e.payload.method === "corax.read_handoff.v1",
    );
    check(
      authorized.handoffTool === "read_summary_v1" &&
        reads.length === 1 &&
        reads[0].turnId === of("turn.completed").at(-1).turnId &&
        reads[0].payload.handoff === authorized.handoff &&
        reads[0].payload.firstResponse?.usage?.total === 11 &&
        of("agent.observed").filter(
          (e) =>
            e.turnId === reads[0].turnId &&
            e.payload.kind === "api" &&
            e.payload.responses.length === 2 &&
            e.payload.responses[0].usage?.total === 11 &&
            e.payload.responses[1].usage === null,
        ).length === 1,
      "tool_receipt",
    );
    (await review("codex", "CORAX_RETURN_F1"))[1].click();
    await wait(
      "back",
      () =>
        !dialog() &&
        active() === "codex" &&
        messages().at(-1) === "已接回公开上下文" &&
        of("turn.completed").length === 3,
    );
    check(
      matching("agent.handoff").length === 4 &&
        matching("agent.handoff").every((c) => c.historySource === "corax") &&
        of("turn.started").at(-1).payload.nativeThread === "local-return" &&
        matching("history.native").length === 8 &&
        matching("history.import").length === 6 &&
        matching("turn.send").length === 4 &&
        of("turn.started").length === 4 &&
        of("turn.failed").length === 1 &&
        new Set(events.map((e) => e.sessionId)).size === 1 &&
        matching("session.create").length === 0 &&
        all(".thread-item").length === 1,
      "handoff_count",
    );
    await stage("handoff");
    const reporterControl = (title) =>
      all("#orchestration label")
        .find((l) => l.querySelector("strong")?.textContent === title)
        ?.querySelector(".ui-select:enabled");
    const choose = dropdown;
    const openPolicy = async () => {
      one(".sidebar-settings-button").click();
      const link = () => one('.settings-section-link[href="#orchestration"]');
      await wait("reporter_link", link);
      link().click();
      await wait("reporter_settings", () => reporterControl("编排总结模型"));
    };
    const closePolicy = async () => {
      one(".settings-back-button").click();
      await wait(
        "reporter_close",
        () => !one(".settings-page") && one("textarea:enabled"),
      );
    };
    await openPolicy();
    check(reporterControl("编排总结模型").value === "", "reporter_default");
    one('.settings-section-link[href="#memory"]').click();
    await wait("memory_native", () => one("#memory form button:enabled"));
    const memory = matching("memory.list").at(-1);
    check(
      memory?.native === true &&
        !memory.executor &&
        memory.sessionId === matching("turn.send").at(-1).sessionId &&
        !one('#memory [role="alert"]') &&
        !one("#memory article"),
      "memory_native_binding",
    );
    one('.settings-section-link[href="#orchestration"]').click();
    await wait("reporter_return", () => reporterControl("编排总结模型"));
    await choose(reporterControl("编排总结模型"), "fixture");
    await wait(
      "reporter_selected",
      () => reporterControl("编排总结模型")?.value === "fixture",
    );
    await closePolicy();
    await openPolicy();
    check(reporterControl("编排总结模型").value === "fixture", "reporter_lost");
    await choose(reporterControl("生成总结"), "manual");
    await wait(
      "reporter_local",
      () =>
        !reporterControl("编排总结模型") &&
        reporterControl("生成总结")?.value === "manual" &&
        one("#orchestration").textContent.includes("不调用模型"),
    );
    await choose(reporterControl("生成总结"), "workflow");
    await wait(
      "reporter_reset",
      () => reporterControl("编排总结模型")?.value === "",
    );
    await choose(reporterControl("编排总结模型"), "fixture");
    await wait(
      "reporter_restored",
      () => reporterControl("编排总结模型")?.value === "fixture",
    );
    check(
      matching("policy.set").length === 4 &&
        !matching("policy.set")[1].policy.reporter &&
        matching("turn.send").length === 4,
      "reporter_scope",
    );
    await closePolicy();
    await edit("/plan @codex 检查 A");
    one(".native-plan-trigger:enabled").click();
    await wait(
      "plan_literal",
      () =>
        one("textarea:enabled")?.value === "这次自己做：@codex 检查 A" &&
        !one(".composer-routing"),
    );
    await edit("请委派：检查 A");
    check(
      submit() &&
        one('.plan-trigger[aria-pressed="true"]') &&
        one('.composer-routing [role="status"]')?.textContent ===
          "委派给独立执行者",
      "explicit_request",
    );
    await edit("/corax parallel 检查 A");
    check(
      submit() &&
        one(".composer-routing").textContent.includes(
          "主 Agent · fixture-main",
        ) &&
        one('.composer-routing [role="status"]')?.textContent ===
          "主 Agent 偏好：自主决定",
      "parallel_participation",
    );
    await edit("分别检查 A");
    check(
      submit() &&
        one(".composer-routing")?.textContent.includes("建议编排") &&
        !one('input[name="executor"]'),
      "suggest_routing",
    );
    await edit("@codex 分别检查 A");
    one(".plan-trigger").click();
    await wait(
      "opt_out",
      () =>
        one("textarea:enabled")?.value === "这次自己做：分别检查 A" &&
        one('.plan-trigger[aria-pressed="false"]') &&
        !one(".composer-routing"),
    );
    check(
      matching("policy.set").length === 4 &&
        matching("turn.send").length === 4 &&
        matching("agent.handoff").length === 4,
      "opt_out_dispatch",
    );
    await edit("@executor CORAX_SUGGEST");
    check(
      !submit() && one(".composer-routing")?.textContent.includes("@executor"),
      "missing_candidate",
    );
    await edit("@codex CORAX_SUGGEST");
    await wait(
      "explicit",
      () => submit() && one('.plan-trigger[aria-pressed="true"]'),
    );
    one(".plan-trigger").click();
    await wait(
      "toggle",
      () =>
        one("textarea:enabled")?.value === "CORAX_SUGGEST" &&
        !one(".composer-routing"),
    );
    await edit("@codex CORAX_SUGGEST");
    await wait("submit_enabled", submit);
    submit().click();
    const back = () =>
      all(".plan-sheet footer button:enabled").find(
        (b) => b.textContent === "交回主 Agent",
      );
    await wait(
      "proposal",
      () =>
        back() &&
        of("plan.revised").length === 1 &&
        of("turn.completed").length === 4,
    );
    check(
      !matching("turn.send").at(-1).executor && !matching("run.start").length,
      "unexpected_executor",
    );
    check(
      of("plan.revised")[0].payload.revision.policy?.reporter?.model ===
        "fixture" &&
        one(".plan-sheet").textContent.includes(
          "编排总结模型 · Codex / fixture",
        ),
      "reporter_review",
    );
    back().click();
    await wait(
      "review",
      () =>
        of("plan.reviewed").length === 1 &&
        one("textarea:enabled")?.value === "这次自己做：核验当前结论",
    );
    const rev = of("plan.revised")[0].payload.revision;
    const rejection = of("plan.reviewed")[0].payload.review;
    check(
      rev.author === "fixture-main" &&
        rev.executors?.length === 1 &&
        rev.executors[0].model === "fixture-main" &&
        of("turn.completed")
          .filter((e) => e.payload.main === "codex")
          .every((e) => e.payload.model === "fixture-main"),
      "selected_identity",
    );
    check(
      rejection.decision === "rejected" &&
        rejection.hash === rev.hash &&
        rejection.revisionId === rev.revisionId &&
        rejection.actor === "local_user" &&
        matching("turn.send").length === 5 &&
        !back(),
      "unexpected_review",
    );
    await edit("这次自己做：核验当前结论 补充验证");
    check(
      !one(".composer-routing") && matching("turn.send").length === 5,
      "auto_resend",
    );
    await wait("submit_enabled", submit);
    submit().click();
    await wait(
      "self",
      () =>
        of("turn.completed").length === 5 &&
        messages().at(-1) === "主线程已独立核验",
    );
    check(
      of("plan.revised").length === 1 &&
        of("plan.reviewed").length === 1 &&
        !of("run.fact").length &&
        !matching("run.start").length &&
        matching("turn.send").length === 6 &&
        !matching("session.create").length &&
        new Set(events.map((e) => e.sessionId)).size === 1 &&
        all(".thread-item").length === 1,
      "unexpected_dispatch",
    );
    // This is an untimed DOM contract check. The foreground smoke has its own
    // strict frame requirements and never uses this fallback for samples.
    await stage("panels");
    checkpoint = "cross_group_model";
    const { verifyThreadModel } = await import("/test/thread-model-window.ts");
    await verifyThreadModel({
      wait,
      edit,
      requests,
      model,
      delayed: () => delayedModel,
      frame,
    });
    checkpoint = "followup_window";
    const { verifyFollowupWindow } = await import("/test/followup-window.ts");
    await verifyFollowupWindow({
      wait,
      edit,
      requests,
      events,
      manual: async () => {
        await openPolicy();
        await choose(reporterControl("生成总结"), "manual");
        await wait(
          "followup_manual",
          () =>
            reporterControl("生成总结")?.value === "manual" &&
            !reporterControl("编排总结模型"),
        );
        await closePolicy();
      },
    });
    checkpoint = "reporter_panel";
    const beforePanel = requests.length;
    await verifyInterventions(() => frame(2));
    check(requests.length === beforePanel, "reporter_panel_dispatch");
    await stage("sources");
    checkpoint = "source_panel";
    const { verifySources } = await import("/test/context-window.ts");
    await verifySources(() => frame(2));
    check(requests.length === beforePanel, "source_panel_dispatch");
    await stage("preferences");
    checkpoint = "monitor_preferences";
    const { verifyMonitorPreferences } =
      await import("/test/monitor-preferences-window.ts");
    await bounded("monitor_preferences", () => verifyMonitorPreferences());
    check(requests.length === beforePanel, "monitor_panel_dispatch");
    checkpoint = "approval_cards";
    const { verifyApprovalCards } = await import("/test/approval-window.ts");
    await bounded("approval_cards", () => verifyApprovalCards(wait));
    check(requests.length === beforePanel, "approval_card_dispatch");
    checkpoint = "composer_participation";
    const { verifyParticipation } =
      await import("/test/participation-window.ts");
    await bounded("composer_participation", () => verifyParticipation());
    check(requests.length === beforePanel, "participation_dispatch");
    checkpoint = "memory_targets";
    const { verifyMemoryTargets } =
      await import("/test/memory-target-window.ts");
    await bounded("memory_targets", () => verifyMemoryTargets(wait));
    check(requests.length === beforePanel, "memory_target_dispatch");
    checkpoint = "rebuild_boundary";
    const { verifyRebuildBoundary } =
      await import("/test/rebuild-boundary-window.ts");
    await bounded("rebuild_boundary", () => verifyRebuildBoundary(wait));
    check(requests.length === beforePanel, "rebuild_dispatch");
    checkpoint = "model_reconnect";
    const { verifyModelReconnect } =
      await import("/test/model-reconnect-window.ts");
    await bounded("model_reconnect", () => verifyModelReconnect(wait));
    check(requests.length === beforePanel, "catalog_dispatch");
    checkpoint = "draft_binding";
    const { verifyDraftBinding } =
      await import("/test/draft-binding-window.ts");
    await bounded("draft_binding", () => verifyDraftBinding(wait, committed));
    check(requests.length === beforePanel, "draft_binding_dispatch");
    checkpoint = "project_return";
    const { verifyProjectReturn } =
      await import("/test/project-return-window.ts");
    await bounded("project_return", () => verifyProjectReturn(wait, committed));
    check(requests.length === beforePanel, "project_return_dispatch");
    location.hash = "passed";
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    const property = /reading ['"]([A-Za-z0-9_]{1,48})['"]/.exec(detail)?.[1];
    const kind =
      error instanceof TypeError
        ? property
          ? `type_error_${property.toLowerCase()}`
          : "type_error"
        : error instanceof ReferenceError
          ? "reference_error"
          : "operation_error";
    location.hash =
      "failed:" +
      (/^[a-z0-9_]{1,90}$/.test(detail)
        ? detail
        : `window_history_${checkpoint}_${kind}`);
  } finally {
    WebSocket.prototype.send = send;
    if (socket) socket.connection.onmessage = original;
  }
})();
