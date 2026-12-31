// Only injected by the isolated desktop-smoke build.
(async () => {
  const one = (selector) => document.querySelector(selector);
  const wait = async (name, ready) => {
    const end = performance.now() + 16000;
    while (!ready()) {
      if (performance.now() > end)
        throw Error(
          name +
            "_" +
            [
              ".corax-shell",
              ".connection-state.is-ready",
              "textarea:enabled",
              ".model-picker-button:enabled",
              ".project-row",
              ".model-picker-option",
              ".thread-item",
              ".error-banner",
            ]
              .map((s) => Number(!!one(s)))
              .join(""),
        );
      await new Promise((resolve) => {
        const observer = new MutationObserver(done);
        const timer = setTimeout(done, 60);
        function done() {
          observer.disconnect();
          clearTimeout(timer);
          resolve();
        }
        observer.observe(document.documentElement, {
          subtree: true,
          childList: true,
          attributes: true,
        });
      });
    }
  };
  const stage = async (name) => {
    location.hash = name;
    await wait(name, () => location.hash === `#ack-${name}`);
  };
  try {
    await wait("welcome", () =>
      one(".setup-skip:enabled, .empty-unassociated:enabled"),
    );
    one(".setup-skip:enabled")?.click();
    await wait("entry", () => one(".empty-unassociated:enabled"));
    await stage("ready");
    one(".empty-unassociated").click();
    await wait(
      "composer",
      () =>
        one("textarea:enabled") &&
        one(".model-picker-button:enabled") &&
        one(".project-row[aria-current=true]"),
    );
    if (
      one(".workspace-branch, .project-gear") ||
      document.body.innerText.includes("unassociated-workspace") ||
      one(".workspace-project").textContent !==
        one(".project-row[aria-current=true]").textContent
    )
      throw Error("scope");
    if (window.__coraxReopen) {
      await wait(
        "history",
        () =>
          document.body.innerText.includes("CORAX_CHAT_ACK") &&
          one(".thread-item"),
      );
    } else {
      one(".model-picker-button").click();
      const option = () =>
        Array.from(document.querySelectorAll(".model-picker-option")).find(
          (e) => e.textContent.includes("fixture"),
        );
      await wait("model", option);
      option().click();
    }
    await stage("first");
    const input = one("textarea:enabled");
    const text = window.__coraxReopen
      ? "CORAX_CHAT_CONTINUE"
      : "CORAX_CHAT_QUESTION";
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await wait("send", () => one(".send-button[type=submit]:enabled"));
    one(".send-button[type=submit]").click();
    await wait(
      "answer",
      () =>
        document.body.innerText.includes(
          window.__coraxReopen ? "CORAX_CONTINUED_ACK" : "CORAX_CHAT_ACK",
        ) &&
        !one(".stop-button") &&
        document.querySelectorAll(".thread-item").length === 1,
    );
    location.hash = "passed";
  } catch (e) {
    location.hash =
      "failed:" + (/^[a-z0-9_]+$/.test(e.message) ? e.message : "script");
  }
})();
