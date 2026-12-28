// Only loaded by the debug WebView smoke feature. Never touch the system clipboard.
window.__coraxHistoryChecks = ({ check, select, wait }) => ({
  async runContexts() {
    const questions = document.querySelectorAll(".message-user .message-body");
    check(questions.length === 2, "context_question_count");
    const runs = select(".recent-runs");
    runs.querySelector("summary").click();
    await wait(() => runs.open);
    const rows = [...runs.querySelectorAll(".run-context")].reverse();
    check(rows.length === 2, "run_context_count");
    for (const [index, row] of rows.entries()) {
      row.querySelector("summary").click();
      await wait(() => row.open);
      const history = row.querySelector(".history-through");
      const sources = row.querySelectorAll(":scope > div");
      const bytes = new TextEncoder().encode(
        questions[index].textContent,
      ).length;
      // The native thread already owns both turns. Only the current request
      // contributes local chat bytes, even after reopening this read-only view.
      check(
        sources.length === 5 &&
          !history &&
          bytes > 0 &&
          sources[0].querySelector("small").textContent === `${bytes} 字节` &&
          sources[4].querySelector("small").textContent ===
            "本轮未附带本地历史",
        "run_context_crossed_turns",
      );
      row.querySelector("summary").click();
    }
    runs.querySelector("summary").click();
  },
  async commandPreview() {
    select(".activity-drawer-toggle").click();
    const row = '.execution-preview[data-kind="command"]';
    await wait(() => select(".activity-drawer.is-open") && select(row));
    select(`${row} summary`).click();
    await wait(() => select(`${row}[open] .execution-output`));
    const drawer = select(".activity-drawer-body");
    check(
      select(`${row} summary`).textContent.includes("退出码 0") &&
        select(`${row} .execution-output`).textContent.trim() ===
          "CORAX_ACTIVITY_OK" &&
        drawer.scrollWidth <= drawer.clientWidth,
      "command_projection_invalid",
    );
    select(".activity-drawer-close").click();
    await wait(() => !select(".activity-drawer.is-open"));
  },
  async summary(readOnly) {
    const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    let json;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(value) {
          json = value;
        },
      },
    });
    try {
      select(".copy-history-summary").click();
      await wait(() => typeof json === "string");
      const data = JSON.parse(json);
      check(data.schemaVersion === 1, "summary_schema");
      check(data.readOnly === readOnly, "summary_read_only");
      check(data.messages.user === 1, "summary_user_count");
      check(data.messages.assistant === 1, "summary_assistant_count");
      check(data.recentApprovals.length === 0, "summary_approvals");
      check(data.recentRuns.length === 1, "summary_run_count");
      check(data.recentRuns[0].status === "completed", "summary_status");
      check(
        data.throughSequence >= data.recentRuns[0].sequence,
        "summary_sequence",
      );
      check(data.context?.length === 5, "summary_sources");
      check(
        !/CORAX_|Reply only|workspace-|dev-window-|[\\/]|Bearer|token|sessionId|threadId|turnId|memoryScopes|provenance/i.test(
          json,
        ),
        "summary_privacy",
      );
    } finally {
      if (previous) Object.defineProperty(navigator, "clipboard", previous);
      else delete navigator.clipboard;
    }
  },
  async offlineReply(send, completed) {
    // Observe the actual UI transport without inspecting its authentication or payload.
    const original = WebSocket.prototype.send;
    let connection;
    WebSocket.prototype.send = new Proxy(original, {
      apply(target, socket, args) {
        if (socket.url === "ws://127.0.0.1:4310/ws") connection = socket;
        return Reflect.apply(target, socket, args);
      },
    });
    try {
      await send();
      await wait(() => connection && select(".stop-button:enabled"));
    } finally {
      WebSocket.prototype.send = original;
    }
    check(!completed(), "reply_before_disconnect");
    connection.close(1000);
    await wait(
      () =>
        connection.readyState === WebSocket.CLOSED &&
        select(".connection-state.is-error"),
      5000,
      true,
    );
    check(!completed(), "terminal_before_disconnect");
    await wait(completed, 50000, true);
    check(!select(".message-assistant"), "reply_visible_offline");
    select(".header-reconnect").click();
    await wait(() => select(".connection-state.is-ready"), 12000, true);
  },
});
