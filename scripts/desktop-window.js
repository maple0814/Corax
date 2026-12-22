// Fixed WebView-only test program, embedded by the debug smoke Cargo feature.
(async () => {
  const select = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const wait = async (predicate, timeout = 12000) => {
    const deadline = Date.now() + timeout;
    while (!predicate()) {
      if (Date.now() >= deadline || select(".error-banner")) throw new Error();
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  const check = (ok) => {
    if (!ok) throw new Error();
  };
  const stage = async (name) => {
    location.hash = name;
    await wait(() => location.hash === `#ack-${name}`, 4000);
  };
  let socket;
  let observer;
  try {
    await wait(
      () => select(".connection-state.is-ready") && select("textarea:enabled"),
    );
    check(
      document.documentElement.lang === "zh-CN" &&
        select(".empty-state") &&
        !select(".message"),
    );
    await stage("ready");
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
        const { type, turnId, sessionId, threadId, seq } = frame.event;
        events.push({ type, turnId, sessionId, threadId, seq });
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
    if (!window.__coraxRestartSmoke) {
      for (const width of [320, 768, 1440]) {
        await stage(`width${width}`);
        await wait(() => window.innerWidth === width);
        await new Promise((resolve) => setTimeout(resolve, 300));
        check(document.documentElement.scrollWidth <= width);
        for (const item of ["textarea", ".send-button", ".language-button"]) {
          const box = select(item).getBoundingClientRect();
          check(
            box.width > 0 &&
              box.left >= 0 &&
              box.right <= width &&
              box.bottom <= innerHeight,
          );
        }
      }
    }
    const ofType = (type) => events.filter((event) => event.type === type);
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
      if (i === 0) {
        select(".language-button").click();
        await wait(
          () =>
            document.documentElement.lang === "en-US" &&
            select("textarea").getAttribute("aria-label") === "Message Codex",
        );
        select(".language-button").click();
        await wait(() => document.documentElement.lang === "zh-CN");
      }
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
      );
    }
    const [session] = ofType("session.started");
    check(
      ofType("session.started").length === 1 &&
        session.threadId &&
        session.sessionId,
    );
    check(
      events.every(
        (e) =>
          e.sessionId === session.sessionId && e.threadId === session.threadId,
      ),
    );
    check(
      new Set(ofType("turn.completed").map((e) => e.turnId)).size ===
        markers.length,
    );
    location.hash = "passed";
  } catch {
    location.hash = "failed";
  } finally {
    observer?.disconnect();
    socket?.close();
  }
})();
