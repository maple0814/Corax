// One synthetic tool event finishes while only the UI WebSocket is disconnected.
(async () => {
  const one = (selector) => document.querySelector(selector);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const users = () =>
    all(".message-user .message-body").map((element) => element.textContent);
  const assistants = () =>
    all(".message-assistant .message-body").map((element) =>
      element.textContent.trim(),
    );
  const ready = () =>
    one(".connection-state.is-ready") &&
    one("textarea:enabled") &&
    one(".model-picker-button:enabled");
  const reconnect = window.__coraxReconnect ?? { tool: false };
  const log = new Map();
  const observed = {
    running: undefined,
    turnRequest: undefined,
    turnRequestId: undefined,
    turnRequestPayloads: [],
    turnResults: 0,
    turnResultFrames: [],
    turnSocket: undefined,
    duplicateSent: false,
    reconnected: false,
    reconnectSocket: undefined,
    reconnectReplayRequestId: undefined,
    gapArmed: false,
    gapDropped: undefined,
    gapReplay: undefined,
  };
  const originalSend = WebSocket.prototype.send;
  const originalClose = WebSocket.prototype.close;
  const originalOwnMessage = Object.getOwnPropertyDescriptor(
    WebSocket.prototype,
    "onmessage",
  );
  let phase = "mount";

  function check(value, code) {
    if (!value) throw Error(code);
  }
  async function wait(name, predicate) {
    phase = name;
    const deadline = performance.now() + 18000;
    while (!predicate()) {
      if (performance.now() > deadline) throw Error("timeout_" + name);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
  async function stage(name) {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  }
  const requests = (type) =>
    [...log.values()].flat().filter((command) => command.type === type);

  try {
    check(reconnect.tool, "tool_fixture_missing");
    location.hash = "ack-loading";
    WebSocket.prototype.send = function (data) {
      if (this.url === "ws://127.0.0.1:4310/ws" && typeof data === "string") {
        const envelope = JSON.parse(data);
        const { command } = envelope;
        if (command) {
          if (!log.has(this)) log.set(this, []);
          log.get(this).push(command);
          if (command.type === "turn.send") {
            observed.turnRequestPayloads.push({
              requestId: envelope.requestId,
              raw: data,
            });
            if (!observed.turnRequest) {
              observed.turnRequest = data;
              observed.turnRequestId = envelope.requestId;
              observed.turnSocket = this;
            }
          }
          if (
            command.type === "session.open" &&
            observed.turnSocket &&
            this !== observed.turnSocket
          ) {
            observed.reconnected = true;
            observed.reconnectSocket = this;
          }
          if (
            command.type === "session.replay" &&
            observed.reconnected &&
            command.sessionId === observed.running?.sessionId &&
            this === observed.reconnectSocket &&
            !observed.reconnectReplayRequestId
          )
            observed.reconnectReplayRequestId = envelope.requestId;
          if (
            command.type === "session.replay" &&
            observed.gapDropped &&
            !observed.gapReplay
          )
            observed.gapReplay = {
              socket: this,
              sessionId: command.sessionId,
              lastSeq: command.lastSeq,
              requestId: envelope.requestId,
            };
        }
      }
      return originalSend.call(this, data);
    };

    let owner = WebSocket.prototype;
    while (owner && !Object.getOwnPropertyDescriptor(owner, "onmessage"))
      owner = Object.getPrototypeOf(owner);
    const message =
      owner && Object.getOwnPropertyDescriptor(owner, "onmessage");
    check(message?.set && message.get, "message_hook_unavailable");
    Object.defineProperty(WebSocket.prototype, "onmessage", {
      configurable: true,
      enumerable: message.enumerable,
      get() {
        return message.get.call(this);
      },
      set(handler) {
        if (typeof handler !== "function") {
          message.set.call(this, handler);
          return;
        }
        message.set.call(this, function (event) {
          if (this.url !== "ws://127.0.0.1:4310/ws") {
            handler.call(this, event);
            return;
          }
          let frame;
          try {
            frame = JSON.parse(event.data);
          } catch {
            handler.call(this, event);
            return;
          }
          if (
            frame?.kind === "result" &&
            frame.requestId === observed.turnRequestId
          ) {
            observed.turnResults++;
            observed.turnResultFrames.push(JSON.stringify(frame));
          }
          if (
            frame?.kind === "result" &&
            frame.requestId === observed.gapReplay?.requestId
          ) {
            check(this === observed.gapReplay.socket, "gap_replay_socket");
            observed.gapReplay.result = frame;
          }
          if (
            frame?.kind === "result" &&
            frame.requestId === observed.reconnectReplayRequestId
          )
            observed.gapArmed = true;
          const activity = frame?.kind === "event" && frame.event;
          if (
            activity?.type === "activity.updated" &&
            activity.payload?.kind === "command" &&
            activity.payload?.status === "completed" &&
            activity.sessionId === observed.running?.sessionId &&
            activity.turnId === observed.running?.turnId &&
            activity.itemId === observed.running?.itemId &&
            observed.gapArmed &&
            !observed.gapDropped
          ) {
            check(Number.isSafeInteger(activity.seq), "gap_sequence_missing");
            observed.gapDropped = {
              eventId: activity.eventId,
              seq: activity.seq,
              sessionId: activity.sessionId,
              turnId: activity.turnId,
              itemId: activity.itemId,
            };
            return;
          }
          handler.call(this, event);
          if (
            activity?.type !== "activity.updated" ||
            activity.payload?.kind !== "command" ||
            activity.payload?.status !== "running" ||
            observed.running
          )
            return;
          observed.running = {
            eventId: activity.eventId,
            itemId: activity.itemId,
            sessionId: activity.sessionId,
            turnId: activity.turnId,
          };
          setTimeout(() => {
            check(observed.turnRequest, "turn_request_missing");
            this.send(observed.turnRequest);
            observed.duplicateSent = true;
            setTimeout(() => originalClose.call(this, 1000, "test probe"), 100);
          }, 250);
        });
      },
    });

    await wait("mount", () => ready() && !one(".startup-splash"));
    const { projectHistory } = await import("/test/project-history-window.ts");
    const { chooseModel, edit } = projectHistory(wait, () => [
      ...users(),
      ...assistants(),
    ]);
    await stage("ready");
    await chooseModel("sunhub/gpt-6.2-astra");
    const prompt = "Start one synthetic read-only tool event, then reply DONE.";
    await edit(prompt);
    one(".send-button[type=submit]:enabled").click();
    await wait("tool_running", () => !!observed.running);
    check(
      requests("session.create").length === 1 &&
        requests("turn.send").length === 1 &&
        log.size === 1,
      "first_dispatch",
    );
    const group = requests("turn.send")[0]?.sessionId;
    check(group && observed.running.sessionId === group, "tool_group");
    await stage("first");
    await wait(
      "disconnected",
      () => one(".header-reconnect:enabled") && !one("textarea:enabled"),
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    check(
      requests("turn.send").length === 2 &&
        observed.duplicateSent &&
        observed.turnRequestPayloads.length === 2 &&
        observed.turnRequestPayloads.every(
          ({ requestId, raw }) =>
            requestId === observed.turnRequestId &&
            raw === observed.turnRequest,
        ) &&
        observed.turnResultFrames.length === 2 &&
        observed.turnResultFrames[0] === observed.turnResultFrames[1] &&
        assistants().filter((text) => text === "DONE").length === 0,
      "completed_while_disconnected",
    );
    one(".header-reconnect:enabled").click();
    await wait("reconnected", () => ready() && log.size === 2);
    await stage("restart");
    await wait(
      "replayed_reply",
      () =>
        ready() &&
        users().filter((text) => text === prompt).length === 1 &&
        assistants().filter((text) => text === "DONE").length === 1 &&
        assistants().some((text) =>
          text.includes("Starting the synthetic command."),
        ) &&
        !one(".message-streaming") &&
        !one(".message-incomplete"),
    );
    one(".activity-drawer-toggle").click();
    await wait("activity_projection", () =>
      one('.activity-list .activity-entry[data-status="completed"]'),
    );
    const completedTools = all(
      '.activity-list .activity-entry[data-status="completed"]',
    ).filter((entry) => entry.querySelector('[data-kind="command"]'));
    const opens = requests("session.open");
    const replayResult = observed.gapReplay?.result;
    const recoveredEvent = replayResult?.events?.find(
      (event) =>
        event.eventId === observed.gapDropped?.eventId &&
        event.seq === observed.gapDropped?.seq,
    );
    check(
      requests("session.create").length === 1 &&
        requests("turn.send").length === 2 &&
        observed.turnResults === 2 &&
        opens.length === 1 &&
        opens[0].sessionId === group &&
        requests("session.replay").length >= 2 &&
        observed.gapDropped &&
        observed.gapReplay &&
        observed.gapReplay.lastSeq === observed.gapDropped.seq - 1 &&
        observed.gapReplay.sessionId === group &&
        observed.gapReplay.socket === observed.reconnectSocket &&
        replayResult?.ok === true &&
        replayResult.sessionId === group &&
        replayResult.replayComplete === true &&
        replayResult.nextSeq >= observed.gapDropped.seq &&
        recoveredEvent?.sessionId === observed.gapDropped.sessionId &&
        recoveredEvent?.turnId === observed.gapDropped.turnId &&
        recoveredEvent?.itemId === observed.gapDropped.itemId &&
        completedTools.length === 1,
      "duplicate_dispatch_or_wrong_group",
    );
    check(
      [...log.values()]
        .flat()
        .every(
          (command) =>
            !/^(approval|history|run)\./.test(command.type) &&
            (!/^(session\.(open|create|replay)|turn\.send)$/.test(
              command.type,
            ) ||
              command.historySource === "corax"),
        ),
      "history_source",
    );
    await stage("passed");
  } catch (error) {
    location.hash =
      "failed:" +
      (/^[a-z_]{1,60}$/.test(error?.message ?? "")
        ? error.message
        : "failed_" + phase);
  } finally {
    WebSocket.prototype.send = originalSend;
    WebSocket.prototype.close = originalClose;
    if (originalOwnMessage)
      Object.defineProperty(
        WebSocket.prototype,
        "onmessage",
        originalOwnMessage,
      );
    else delete WebSocket.prototype.onmessage;
  }
})();
