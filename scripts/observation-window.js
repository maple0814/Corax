// Only embedded by the explicit, isolated debug smoke. The extra socket never sends commands.
(async () => {
  const one = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const frame = (required = false) =>
    new Promise((resolve, reject) => {
      const id = requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
      // WebKit can pause frames while a window is opening. Poll readiness,
      // but never count a timeout as a visible timing sample.
      const timer = setTimeout(
        () => {
          cancelAnimationFrame(id);
          if (required) reject(new Error("no_frame_" + phase));
          else resolve();
        },
        required ? 1000 : 100,
      );
    });
  let index = 0,
    socket,
    phase = "start";
  function check(ok, reason) {
    if (!ok) throw new Error(reason);
  }
  async function wait(name, predicate, ms = 4000, diagnostic) {
    phase = name;
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start >= ms)
        throw new Error("timeout_" + name + (diagnostic?.() ?? ""));
      await frame();
    }
  }
  // Wake on either the UI commit or the independent socket receipt. Polling
  // once per frame here would spend a third paint opportunity before confirm.
  async function waitForSample(name, predicate, diagnostic) {
    phase = name;
    if (predicate()) return;
    await new Promise((resolve, reject) => {
      const observer = new MutationObserver(checkSample);
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("timeout_" + name + (diagnostic?.() ?? "")));
      }, 4000);
      function cleanup() {
        clearTimeout(timer);
        observer.disconnect();
        socket.removeEventListener("message", checkSample);
      }
      function checkSample() {
        if (predicate()) {
          cleanup();
          resolve();
        }
      }
      observer.observe(one(".agent-monitor"), {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
      socket.addEventListener("message", checkSample);
    });
  }
  function visibilityFailure(node) {
    if (document.hidden) return "hidden";
    if (!document.hasFocus()) return "blurred";
    if (!node?.isConnected) return "detached";
    const r = node.getBoundingClientRect();
    if (!r.height || !r.width) return "empty";
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    if (x < 0 || x >= innerWidth || y < 0 || y >= innerHeight) return "outside";
    if (!node.contains(document.elementFromPoint(x, y))) return "obscured";
  }
  async function confirm(node, matches) {
    node.scrollIntoView({ block: "center", behavior: "instant" });
    for (let i = 0; i < 2; i++) {
      await frame(true);
      const reason = visibilityFailure(node);
      if (reason) throw new Error(`not_visible_${phase}_${reason}`);
      check(matches(), "changed_" + phase);
    }
    location.hash = "sample-" + index++;
  }
  try {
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
        /^[a-f0-9]{48}$/.test(data.token),
      "bootstrap",
    );
    socket = new WebSocket("ws://127.0.0.1:4310/ws", [
      "corax.v1",
      "corax.auth." + data.token,
    ]);
    const events = [],
      observations = [];
    let ready = false;
    socket.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.kind === "ready") ready = true;
      if (msg.kind === "event") {
        events.push(msg.event);
        if (msg.event.type === "agent.observed")
          observations.push(msg.event.payload);
      }
    };
    await wait("ws", () => ready);
    one(".startup-splash")?.click();
    await wait("workbench", () => !one(".startup-splash"));
    const box = one("textarea:enabled");
    location.hash = "foreground";
    await wait("focus_ack", () => location.hash === "#focused", 12000);
    box.focus();
    await wait(
      "foreground",
      () => !visibilityFailure(box),
      12000,
      () =>
        `_hidden${Number(document.hidden)}_focus${Number(document.hasFocus())}_input${Number(document.activeElement === box)}`,
    );
    await frame(true);
    await frame(true);
    check(!visibilityFailure(box), "foreground_lost");
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(box, "CORAX_OBSERVE_F3");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("send", () => one(".send-button[type=submit]:enabled"));
    one(".send-button").click();
    await wait("turn", () => events.some((e) => e.type === "turn.started"));
    one(".panel-toggle").click();
    await wait("picker", () => one(".desk-picker")?.offsetWidth);
    if (one(".desk-picker").getAttribute("aria-expanded") === "false")
      one(".desk-picker").click();
    await wait("menu", () => one(".surface-options")?.offsetWidth);
    one('.surface-options button[data-panel="agents"]').click();
    const cards = () => all(".agent-monitor .instance-entry");
    const card = (id, turn = "t-" + id) =>
      cards().find(
        (x) =>
          x.querySelector("strong").textContent.endsWith(" · " + id) &&
          (id === "main" ||
            x.querySelector("small").textContent.includes(turn)),
      );
    await wait(
      "children",
      () => cards().length === 3 && observations.length === 2,
    );
    check(
      observations.every(
        (x) =>
          x.kind === "child" && x.parent === "main" && x.status === "running",
      ),
      "child_scope",
    );
    const ids = ["main", "alpha", "beta"];
    const detailIs = (identity) =>
      all(".agent-monitor .instance-detail > small").some(
        (node) => node.textContent === identity,
      );
    const selected = (id) =>
      card(id)?.getAttribute("aria-pressed") === "true" &&
      detailIs(id + " t-" + id);
    const values = () =>
      all(".usage-inspector dd").map((x) =>
        Number(x.textContent.replace(/,/g, "")),
      );
    let cursor = 2;
    for (let n = 1; n <= 100; n++) {
      for (const [i, id] of ids.entries()) {
        card(id).click();
        await wait("select", () => selected(id));
        if (n === 51) {
          await wait(
            "compact",
            () =>
              observations[cursor]?.kind === "compacted" &&
              one(".usage-inspector p")?.textContent.includes("已压缩") &&
              !one(".usage-inspector meter"),
          );
          check(observations[cursor++].nativeThread === id, "compact_id");
        }
        const expected = [n + 100 * i, 400 * (i + 1), n + 500 * (i + 1)];
        const match = () =>
          selected(id) &&
          values().join() === expected.join() &&
          one(".usage-inspector meter")?.value ===
            Math.floor((expected[0] * 100) / expected[1]);
        await waitForSample(
          "usage",
          () => observations[cursor] && match(),
          () => {
            const sample = observations[cursor];
            const code = (x) =>
              Number.isInteger(x) && x >= 0 && x <= 9999 ? x : "x";
            return `_ws${code(observations.length)}_in${code(sample?.usage?.input)}_sel${Number(selected(id))}_dom${values().slice(0, 3).map(code).join("_")}_pct${code(one(".usage-inspector meter")?.value)}_fg${Number(!document.hidden && document.hasFocus())}`;
          },
        );
        const sample = observations[cursor++];
        check(
          sample.kind === "usage" &&
            sample.nativeThread === id &&
            sample.nativeTurn === "t-" + id &&
            sample.usage.input === expected[0] &&
            sample.usage.window === expected[1] &&
            sample.usage.total === expected[2],
          "usage_event",
        );
        await confirm(one(".usage-inspector dd"), match);
      }
    }
    for (let i = 0; i < 50; i++) {
      const id = "job" + i;
      for (const [status, label] of [
        ["running", "运行中"],
        ["completed", "已完成"],
      ]) {
        const statusNode = () => card(id)?.querySelector("small");
        await waitForSample(
          "status",
          () =>
            observations[cursor] && statusNode()?.textContent.includes(label),
        );
        const sample = observations[cursor++];
        check(
          sample.kind === "child" &&
            sample.nativeThread === id &&
            sample.status === status &&
            sample.parent === "main",
          "status_event",
        );
        const node = statusNode();
        await confirm(
          node,
          () => node === statusNode() && node.textContent.includes(label),
        );
      }
    }
    await wait(
      "done",
      () =>
        events.some((e) => e.type === "turn.completed") &&
        cards().every((x) => x.textContent.includes("已完成")),
    );
    check(
      index === 400 &&
        observations.length === cursor + 6 &&
        cards().length === 54 &&
        new Set(events.map((e) => e.sessionId)).size === 1 &&
        all(".thread-item").length === 1,
      "counts",
    );
    const follow = observations.slice(cursor + 2);
    check(
      follow.every(
        (x) => x.nativeThread === "alpha" && x.nativeTurn === "t-next",
      ) &&
        follow.map((x) => x.status ?? x.kind).join() ===
          "running,compacted,usage,completed",
      "follow_events",
    );
    card("alpha", "t-next").click();
    await wait(
      "follow_usage",
      () =>
        detailIs("alpha t-next") &&
        values().join() === "20,200,80" &&
        one(".usage-inspector meter")?.value === 10,
    );
    for (const [i, id] of ids.entries()) {
      card(id).click();
      await wait(
        "last",
        () =>
          selected(id) &&
          values().join() ===
            [100 + 100 * i, 400 * (i + 1), 100 + 500 * (i + 1)].join(),
      );
    }
    const hide = one(".agent-monitor input[type=checkbox]");
    hide.click();
    await wait("hide", () => !cards().length && !one(".instance-detail"));
    hide.click();
    await wait("show", () => cards().length === 54 && selected("beta"));
    phase = "intervention_fixture";
    const { verifyInterventions } = await import("/test/monitor-window.ts");
    await verifyInterventions();
    location.hash = "passed";
  } catch (e) {
    const reason = /^[a-z0-9_]{1,64}$/.test(e.message) ? e.message : phase;
    location.hash = "failed:" + reason + "_" + index;
  } finally {
    socket?.close();
  }
})();
