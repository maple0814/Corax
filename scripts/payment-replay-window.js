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
  let checkpoint = "loading";
  try {
    location.hash = "ack-loading";
    await wait(
      "ready",
      () => one(".connection-state.is-ready") && one("textarea:enabled"),
      25000,
    );
    await stage("ready");
    const done = one(".done-heading");
    if (
      done &&
      !done.disabled &&
      done.getAttribute("aria-expanded") === "false"
    )
      done.click();
    await wait(
      "messages",
      () =>
        all(".thread-item").length === 1 &&
        one(".model-picker-button span")?.textContent ===
          "Codex · fixture-next" &&
        all(".message-user").length === 2 &&
        all(".message-assistant").length === 2,
    );
    check(
      one("textarea:enabled") &&
        all(".message-user")[1].textContent.includes(
          "我在图中标记了这处遗漏。",
        ) &&
        !all(".message-user")[1].textContent.includes("我已认可") &&
        all(".message-user")[1].textContent.includes("重复回调不能重复记账") &&
        all(".message-assistant")[1].textContent.includes("复核重复回调保护"),
      "history_body",
    );
    await panel();
    await wait("versions", () => Number(version()?.dataset.optionCount) === 2);
    for (const n of [1, 2]) {
      await dropdown(version(), n - 1);
      await wait("version", () =>
        one(".implementation-panel > strong")?.textContent.includes(
          "payment-" + n,
        ),
      );
      await select(n === 1 ? 7 : 8);
      check(
        pressed(n === 1 ? "指出遗漏" : "认可此节点") &&
          !pressed(n === 1 ? "认可此节点" : "指出遗漏"),
        "restored_opinion",
      );
      check(
        one(".implementation-panel").innerText.includes(
          n === 1
            ? "#6 · payment.test.mjs · 退出码 1"
            : "#15 · payment.test.mjs · 退出码 0",
        ),
        "restored_test",
      );
      const { verifyPaymentTrace } =
        await import("/test/payment-drawing-window.ts");
      await verifyPaymentTrace(n, wait);
      button("查看此行源码").click();
      await wait(
        "missing",
        () =>
          output()?.includes("文件版本已变化") ||
          output()?.includes("文件丢失"),
      );
    }
    await stage("restart");
    check(
      all(".thread-item").length === 1 && one("textarea:enabled"),
      "history_mutated",
    );
    location.hash = "passed";
  } catch (e) {
    location.hash =
      "failed:" +
      (e instanceof Error && /^[a-z_]{1,85}$/.test(e.message)
        ? e.message
        : "payment_" + checkpoint);
  }
})();
