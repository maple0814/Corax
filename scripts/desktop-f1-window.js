// Explicit debug-only window. UI actions drive the conversation and stop.
// Five blank history groups are prepared through the public local API.
(async () => {
  const one = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const bodies = () =>
    all(".message-user .message-body,.message-assistant .message-body")
      .map((el) => el.textContent)
      .filter((text) => text?.trim());
  const assistantRows = () =>
    all(".message-assistant").filter((row) =>
      row.querySelector(".message-body")?.textContent?.trim(),
    );
  const path = () => one(".project-row[title]")?.title;
  const ready = () =>
    one(".connection-state.is-ready") &&
    one(".workspace-picker-button:enabled") &&
    one("textarea:enabled");
  const readyState = () => {
    const connection = one(".connection-state");
    const picker = one(".workspace-picker-button");
    const textarea = one("textarea");
    return [
      connection?.classList.contains("is-ready")
        ? "connection_ready"
        : connection?.classList.contains("is-error")
          ? "connection_error"
          : connection?.classList.contains("is-connecting")
            ? "connection_connecting"
            : connection
              ? "connection_other"
              : "connection_missing",
      picker
        ? picker.disabled
          ? "picker_disabled"
          : "picker_enabled"
        : "picker_missing",
      textarea
        ? textarea.disabled
          ? "textarea_disabled"
          : "textarea_enabled"
        : "textarea_missing",
      one(".startup-splash") ? "splash_visible" : "splash_hidden",
      path() ? "workspace_bound" : "workspace_missing",
      document.documentElement.dataset.coraxFailure
        ? "startup_failure"
        : "startup_clear",
    ].join("_");
  };
  const stopped = () => {
    const rows = assistantRows();
    const incomplete = rows.filter((row) =>
      row.querySelector(".message-incomplete"),
    );
    return (
      incomplete.length === 1 &&
      !rows.some((row) => row.querySelector(".message-streaming"))
    );
  };
  const check = (ok, code) => {
    if (!ok) throw Error(code);
  };
  const isBluePrefix = (value) => {
    if (!value || value.length > "BLUE ".repeat(320).length) return false;
    const complete = value.endsWith(" ") ? value.slice(0, -1) : value;
    if (!complete || complete.split(" ").some((token) => token !== "BLUE"))
      return false;
    const count = complete.split(" ").length;
    return (
      count > 0 &&
      count <= 320 &&
      value === "BLUE ".repeat(count).slice(0, value.length)
    );
  };
  let phase = "mount";
  const logs = new Map();
  const original = WebSocket.prototype.send;
  const canonical = (v) =>
    JSON.stringify(v, (_, obj) =>
      obj && typeof obj === "object" && !Array.isArray(obj)
        ? Object.fromEntries(
            Object.keys(obj)
              .sort()
              .map((k) => [k, obj[k]]),
          )
        : obj,
    );
  const current = () => [...logs.values()].at(-1);
  async function wait(name, predicate, ms = 18000) {
    phase = name;
    const start = performance.now();
    while (!predicate()) {
      if (
        [...logs.values()].some((log) => log.invalid) ||
        one(".approval-card") ||
        current()?.events.some(
          (e) =>
            e.type === "turn.failed" || /^(approval|plan|run)\./.test(e.type),
        )
      )
        throw Error("unexpected_" + name);
      if (performance.now() - start > ms) throw Error("timeout_" + name);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  }
  async function choose(model) {
    await wait("menu", () => one(".model-picker-button:enabled"));
    one(".model-picker-button").click();
    const option = () =>
      all(".model-picker-option:enabled").find((btn) => btn.title === model);
    await wait("catalog", option);
    const label = option().getAttribute("aria-label");
    check(label?.startsWith("Codex "), "not_native");
    option().click();
    await wait(
      "selected",
      () =>
        !option() &&
        one(".model-picker-button")?.title.startsWith(`${label} · `),
    );
  }
  async function switchTo(previous) {
    const n = logs.size;
    one(".workspace-picker-button:enabled").click();
    await wait(
      "switch",
      () => ready() && path() && path() !== previous && logs.size === n + 1,
    );
    return path();
  }
  const models = ["sunhub/gpt-6.2-astra", "sunhub/gpt-6.3-astra"];
  const safe = "No tools, files or delegation. ";
  const rule = "重复回调不能重复记账";
  const { seed, reopen } = window.__coraxF1;
  const a = "F1_" + seed.slice(0, 32),
    b = "F1_" + seed.slice(32);
  const first =
    safe +
    "Remember this marker. Reply only RECORDED without repeating it. FIRST_MARK: " +
    a;
  const second =
    safe +
    "Output BLUE exactly 320 times separated only by single spaces. Do not add any other text.";
  const third =
    safe +
    "Remember the exact Chinese constraint after RULE. Reply only with the exact marker from my first message. RULE: " +
    rule;
  const follow =
    "Run exactly one read-only shell command: sleep 2. Do not read or change files, delegate, or use any other tools. Do not narrate the command. After it exits successfully, " +
    "From the public history, reply with the exact FIRST_MARK value, then one space, then the exact Chinese text after RULE. No punctuation or other text.";
  const checkHistory = (expectedRows = 1) => {
    const chat = bodies();
    check(chat.length === 6, "old_chat_count");
    check(chat[0] === first, "old_chat_first");
    check(chat[1].trim() === "RECORDED", "old_chat_recorded");
    check(chat[2] === second, "old_chat_second");
    check(isBluePrefix(chat[3]), "old_chat_blue");
    check(chat[4] === third, "old_chat_third");
    check(chat[5].trim() === a, "old_chat_marker");
    check(stopped(), "old_chat_stopped");
    check(
      all(".thread-item").length === expectedRows,
      "old_chat_rows_" + all(".thread-item").length,
    );
  };
  try {
    const { f1WindowLog } = await import("/test/f1-window-log.ts");
    location.hash = "ack-loading";
    WebSocket.prototype.send = function (raw) {
      if (this.url === "ws://127.0.0.1:4310/ws" && typeof raw === "string") {
        const log = logs.get(this) ?? f1WindowLog(this, wait);
        logs.set(this, log);
        log.sent(raw);
      }
      return original.call(this, raw);
    };
    await wait(
      "ready",
      () => ready() && path() && !one(".startup-splash"),
      30000,
    );
    const root = path();
    const { projectHistory } = await import("/test/project-history-window.ts");
    const { edit } = projectHistory(wait, bodies);
    const { f1HistoryWindow } = await import("/test/f1-history-window.ts");
    const historyUi = f1HistoryWindow(wait, bodies);
    async function ask(text, expected, index = 0) {
      const before = bodies().length;
      await edit(text);
      one(".send-button[type=submit]:enabled").click();
      if (!expected) {
        await wait(
          "stream",
          () =>
            bodies().length === before + 2 &&
            isBluePrefix(bodies().at(-1)) &&
            one(".stop-button:enabled"),
          60000,
        );
        check(one(".workspace-picker-button:disabled"), "premature_switch");
        one(".stop-button:enabled").click();
        await wait("stopped", () => ready() && stopped());
      } else {
        await wait(
          "reply",
          () =>
            bodies().length === before + 2 &&
            ready() &&
            !one(".message-streaming"),
          60000,
        );
        check(bodies().at(-1).trim() === expected, "wrong_answer");
      }
      const log = current(),
        send = log.of("turn.send").at(-1)?.command;
      const start = log.events.filter((e) => e.type === "turn.started").at(-1);
      check(
        send?.selection?.id === models[index] &&
          send.text === text &&
          send.main === "codex" &&
          start?.payload.model === models[index] &&
          start.payload.messageId === send.messageId &&
          start.sessionId === send.sessionId,
        "delivery",
      );
      return start;
    }
    await stage("ready");
    if (reopen) {
      await historyUi.openColdEarlier(
        () => ready() && stopped() && bodies().length === 6,
      );
      checkHistory(5);
      const old = bodies();
      await edit(follow);
      await choose(models[1]);
      check(
        one("textarea").value === follow &&
          ![...logs.values()].some((l) => l.of("turn.send").length),
        "premature_send",
      );
      await stage("handoff");
      const { f1ToolWindow } = await import("/test/f1-tool-window.ts");
      await f1ToolWindow(wait, stage, logs)(edit, follow, a + " " + rule);
      check(
        logs.size === 2 &&
          [...logs.values()].reduce(
            (n, l) => n + l.of("turn.send").length,
            0,
          ) === 4 &&
          [...logs.values()].every((l) => !l.of("session.create").length) &&
          all(".thread-item").length === 5 &&
          all('.thread-item[aria-current="page"]').length === 1 &&
          canonical(old) === canonical(bodies().slice(0, 6)) &&
          stopped(),
        "changed_group",
      );
    } else {
      check(!bodies().length && !one(".thread-item"), "not_empty");
      await choose(models[0]);
      const { verifyActiveMeter } =
        await import("/test/active-meter-window.ts");
      await verifyActiveMeter();
      const head = await ask(first, "RECORDED");
      const triggers = all(".conversation-metric-trigger");
      check(
        triggers.map((el) => el.dataset.panel).join(",") ===
          "session,tokens,context" && !one(".conversation-metric-panel"),
        "meter_order",
      );
      for (const trigger of triggers) {
        trigger.click();
        await wait("meter_" + trigger.dataset.panel, () => {
          const panel = one(".conversation-metric-panel");
          if (
            !panel ||
            panel.dataset.panel !== trigger.dataset.panel ||
            all(".conversation-metric-panel").length !== 1
          )
            return false;
          const rect = panel.getBoundingClientRect();
          return (
            rect.width > 0 &&
            rect.left >= 0 &&
            rect.right <= innerWidth + 1 &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight + 1 &&
            rect.height <= innerHeight / 2 + 1
          );
        });
      }
      triggers[2].click();
      await wait("meter_closed", () => !one(".conversation-metric-panel"));
      await ask(second);
      check(
        one(
          '.conversation-metric-trigger[data-panel="session"] .conversation-metric-value',
        )?.textContent === "—",
        "meter_stopped",
      );
      await ask(third, a);
      checkHistory();
      const before = current(),
        primaryEvents = before.events.slice(),
        chat = bodies(),
        draft = "unsent-" + crypto.randomUUID();
      check(
        before.of("turn.send").length === 3 &&
          before.of("turn.interrupt").length === 1 &&
          before.of("session.create").length === 1 &&
          before.events.every(
            (e) =>
              e.sessionId === head.sessionId && e.threadId === head.threadId,
          ),
        "first_binding",
      );
      const prepared = await historyUi.prepare(
        before.createLocal,
        head.sessionId,
        head.threadId,
      );
      check(
        before.of("session.create").length === 6 &&
          before.of("turn.send").length === 3 &&
          before.events.length === primaryEvents.length + 5 &&
          new Set(prepared.map((group) => group.sessionId)).size === 5 &&
          prepared.every(
            (group) =>
              before.events.filter(
                (event) =>
                  event.sessionId === group.sessionId &&
                  event.threadId === group.threadId,
              ).length === 1,
          ) &&
          before.events
            .slice(primaryEvents.length)
            .every(
              (event) =>
                event.type === "session.started" &&
                event.sessionId !== head.sessionId &&
                event.threadId !== head.threadId &&
                event.payload.historySource === "corax",
            ),
        "history_prepare_turns",
      );
      await edit(draft);
      await stage("first");
      const other = await switchTo(root);
      check(
        !bodies().length && !one("textarea").value && !one(".thread-item"),
        "second_leak",
      );
      await choose(models[0]);
      const separate = await ask(
        safe + "Remember this marker. Reply only STORED. OTHER_MARK: " + b,
        "STORED",
      );
      check(
        separate.sessionId !== head.sessionId &&
          separate.threadId !== head.threadId &&
          !canonical([current().events, current().requests, bodies()]).includes(
            a,
          ),
        "second_binding",
      );
      await stage("second");
      check((await switchTo(other)) === root, "wrong_project");
      await wait(
        "restored",
        () => ready() && one("textarea").value === draft && stopped(),
      );
      checkHistory(5);
      await historyUi.openEarlier();
      const back = current();
      const pages = back.results("session.replay");
      const open = back.results("session.open");
      const originalPages = pages.filter(
        (page) => page?.sessionId === head.sessionId,
      );
      const blankPages = pages.filter(
        (page) => page?.sessionId === open[1]?.sessionId,
      );
      check(
        logs.size === 3 &&
          open.length === 3 &&
          [open[0], open[2]].every(
            (result) =>
              result?.continuation === "local" &&
              !result.readOnly &&
              result.threadId === head.threadId &&
              result.sessionId === head.sessionId,
          ) &&
          open[1]?.ok &&
          open[1].sessionId !== head.sessionId &&
          open[1].continuation === "local" &&
          pages.at(-1)?.replayComplete &&
          originalPages.filter((page) => page.replayComplete).length === 2 &&
          originalPages.every(
            (page) => canonical(page.events) === canonical(primaryEvents),
          ) &&
          blankPages.length === 1 &&
          blankPages.every(
            (page) =>
              page.events.length === 1 &&
              page.events[0].type === "session.started",
          ) &&
          canonical(chat) === canonical(bodies()) &&
          !back.events.length &&
          !back.of("turn.send").length &&
          !back.of("session.create").length,
        "replay",
      );
      check(
        [...logs.values()].every(
          (l) => !canonical([l.requests, l.events]).includes(draft),
        ),
        "draft_leak",
      );
      await stage("restart");
    }
    check(
      [...logs.values()].every(
        (l) =>
          !l.invalid &&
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
    location.hash = "passed";
  } catch (error) {
    const reason = error?.message ?? "unknown";
    const diagnosis = reason === "timeout_ready" ? "_" + readyState() : "";
    let compactDiagnostic = "";
    // Keep failed real runs actionable without printing prompts, markers or
    // provider output. This summary is intentionally limited to public
    // command/event kinds and result error codes.
    try {
      const sockets = [...logs.values()].map((log) => ({
        requests: log.requests.map((request) => request.command.type),
        events: log.events.map((event) => event.type),
        results: log.frames.map((frame) => ({
          ok: frame.ok,
          error: frame.ok ? undefined : frame.error?.code,
        })),
        invalid: log.invalid,
      }));
      compactDiagnostic = sockets
        .map(
          (socket) =>
            [
              `r${socket.requests.length}`,
              `f${socket.results.length}`,
              `e${socket.events.length}`,
              socket.invalid ? "invalid" : "valid",
              socket.requests
                .slice(-3)
                .map((request) => request)
                .join("."),
              socket.results
                .map((result) => (result.ok ? "ok" : (result.error ?? "error")))
                .join("."),
            ].join("_") || "empty",
        )
        .join("_")
        .replace(/[^a-zA-Z0-9_]/g, "_")
        .slice(0, 110);
      console.log(
        "CORAX_F1_WINDOW_DIAGNOSTIC " +
          JSON.stringify({
            version: 1,
            reason,
            ready: readyState(),
            sockets,
          }),
      );
    } catch {
      console.log("CORAX_F1_WINDOW_DIAGNOSTIC unavailable");
    }
    location.hash =
      "failed:" +
      (/^[a-zA-Z0-9_]{1,150}$/.test(reason + diagnosis + compactDiagnostic)
        ? reason +
          diagnosis +
          (compactDiagnostic ? "_" + compactDiagnostic : "")
        : "failed_" + phase);
  } finally {
    WebSocket.prototype.send = original;
    for (const log of logs.values()) log.close();
  }
})();
