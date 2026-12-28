// Two controlled exits in one real debug window. The only sends are explicit button clicks.
(async () => {
  const one = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const bodies = () =>
    all(".message-user .message-body,.message-assistant .message-body").map(
      (e) => e.textContent,
    );
  const ready = () =>
    one(".connection-state.is-ready") &&
    one("textarea:enabled") &&
    one(".model-picker-button:enabled");
  const root = () => one(".project-row[title]")?.title;
  const reconnect = window.__coraxReconnect ?? { real: false, seed: "" };
  const logs = new Map();
  const original = WebSocket.prototype.send;
  let phase = "mount";
  function check(value, code) {
    if (!value) throw Error(code);
  }
  function isBluePrefix(value) {
    const complete = value.endsWith(" ") ? value.slice(0, -1) : value;
    return (
      !!complete &&
      /^(?:BLUE ?)+$/.test(value) &&
      complete.split(" ").length > 0
    );
  }
  async function wait(name, check) {
    phase = name;
    const deadline = performance.now() + 18000;
    while (!check()) {
      if (performance.now() > deadline) throw Error("timeout_" + name);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  }
  const requests = (type) =>
    [...logs.values()].flat().filter((c) => c.type === type);
  try {
    location.hash = "ack-loading";
    WebSocket.prototype.send = function (data) {
      if (this.url === "ws://127.0.0.1:4310/ws" && typeof data === "string") {
        const { command } = JSON.parse(data);
        if (command) {
          if (!logs.has(this)) logs.set(this, []);
          logs.get(this).push(command);
        }
      }
      return original.call(this, data);
    };
    await wait("mount", () => ready() && root() && !one(".startup-splash"));
    const path = root();
    const { projectHistory } = await import("/test/project-history-window.ts");
    const { edit } = projectHistory(wait, bodies);
    async function chooseModel(id) {
      await wait("model_button", () => one(".model-picker-button:enabled"));
      one(".model-picker-button").click();
      const option = () =>
        all(".model-picker-option:enabled").find(
          (button) => button.title === id,
        );
      await wait("model_list", option);
      const label = option().querySelector("span")?.textContent;
      check(label?.startsWith("Codex "), "catalog_label");
      option().click();
      await wait(
        "model_choice",
        () =>
          !option() && one(".model-picker-button span")?.textContent === label,
      );
    }
    await stage("ready");
    await chooseModel("sunhub/gpt-6.2-astra");
    const marker = reconnect.real ? "F1_" + reconnect.seed : "";
    const firstRequest = reconnect.real
      ? "No tools, files or delegation. Remember this marker without repeating it. Output BLUE exactly 320 times separated only by single spaces. FIRST_MARK: " +
        marker
      : "Remember the amber constraint";
    const followRequest = reconnect.real
      ? "No tools, files or delegation. From the Corax public history, reply only with the exact FIRST_MARK value. No punctuation or other text."
      : "Continue the unfinished answer";
    await edit(firstRequest);
    one(".send-button[type=submit]:enabled").click();
    await wait(
      "partial",
      () =>
        bodies().length === 2 &&
        (reconnect.real
          ? isBluePrefix(bodies()[1])
          : bodies()[1].startsWith("partial")) &&
        one(".message-streaming"),
    );
    const first = bodies();
    const group = requests("turn.send")[0]?.sessionId;
    check(group && logs.size === 1, "group");
    await stage("first");
    async function crash(name, n) {
      await stage(name);
      await wait(
        "disconnect",
        () => one(".header-reconnect:enabled") && !one("textarea:enabled"),
      );
      check(logs.size === n && requests("turn.send").length === n, "premature");
      const reconnect = one(".header-reconnect:enabled");
      reconnect.click();
      reconnect.click();
      await wait(
        "reconnected",
        () => ready() && logs.size === n + 1 && one(".message-incomplete"),
      );
      check(
        root() === path &&
          all(".thread-item").length === 1 &&
          requests("turn.send").length === n &&
          requests("session.create").length === 1 &&
          requests("session.open").length === n &&
          requests("session.open").every((c) => c.sessionId === group),
        "wrong_group",
      );
    }
    await crash("restart", 1);
    const recovered = bodies();
    check(
      reconnect.real
        ? recovered.length === first.length &&
            isBluePrefix(first[1]) &&
            isBluePrefix(recovered[1]) &&
            recovered[1].startsWith(first[1])
        : JSON.stringify(first) === JSON.stringify(recovered),
      "changed_partial",
    );
    await chooseModel("sunhub/gpt-6.3-astra");
    await edit(followRequest);
    one(".send-button[type=submit]:enabled").click();
    await wait(
      "reply",
      () =>
        ready() &&
        bodies().length === 4 &&
        (reconnect.real
          ? bodies()[3].trim() === marker
          : bodies()[3].includes("amber constraint")),
    );
    const after = bodies();
    check(
      (reconnect.real
        ? after[3].trim() === marker
        : after[3].includes("unfinished response") &&
          after[3].includes("partial")) &&
        requests("turn.send")[1].sessionId === group,
      "history",
    );
    await edit("unsent-reconnect-draft");
    await stage("second");
    await crash("handoff", 2);
    check(
      one("textarea").value === "unsent-reconnect-draft" &&
        JSON.stringify(bodies()) === JSON.stringify(after) &&
        all(".message-incomplete").length === 1,
      "draft",
    );
    check(
      [...logs.values()]
        .flat()
        .every(
          (c) =>
            !/^(approval|history|run)\./.test(c.type) &&
            (!/^(session\.(open|create|replay)|turn\.send)$/.test(c.type) ||
              c.historySource === "corax"),
        ),
      "source",
    );
    location.hash = "passed";
  } catch (error) {
    location.hash =
      "failed:" +
      (/^[a-z_]{1,60}$/.test(error?.message ?? "")
        ? error.message
        : "failed_" + phase);
  } finally {
    WebSocket.prototype.send = original;
  }
})();
