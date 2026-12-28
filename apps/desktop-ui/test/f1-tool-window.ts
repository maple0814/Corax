import type { F1Wait, F1WindowLog } from "./f1-window-log.js";

export function f1ToolWindow(
  wait: F1Wait,
  stage: (name: string) => Promise<void>,
  logs: Map<WebSocket, F1WindowLog>,
) {
  const one = <T extends Element = HTMLElement>(s: string) =>
    document.querySelector<T>(s);
  const all = (s: string) => [...document.querySelectorAll(s)];
  const current = () => [...logs.values()].at(-1)!;
  const check = (ok: unknown, code: string) => {
    if (!ok) throw Error(code);
  };
  return async (
    edit: (text: string) => Promise<void>,
    text: string,
    expected: string,
  ) => {
    const first = current();
    await edit(text);
    one<HTMLButtonElement>(".send-button[type=submit]:enabled")!.click();
    await wait(
      "tool_running",
      () =>
        first.events.some(
          (e) =>
            e.type === "activity.updated" && e.payload.status === "running",
        ),
      60000,
    );
    const running = first.events.find(
      (e) => e.type === "activity.updated" && e.payload.status === "running",
    )!;
    const sent = first.of("turn.send");
    check(
      sent.length === 1 && sent[0].command.type === "turn.send",
      "tool_one_send",
    );
    const request = sent[0];
    const command = request.command;
    if (command.type !== "turn.send") throw Error("tool_one_send");
    const raw = first.raws.get(request.requestId);
    check(
      raw && running.sessionId === command.sessionId,
      "tool_request_binding",
    );
    first.socket.send(raw!);
    await wait(
      "duplicate_receipt",
      () =>
        first.frames.filter((r) => r.requestId === request.requestId).length ===
        2,
    );
    const receipts = first.frames.filter(
      (r) => r.requestId === request.requestId,
    );
    check(
      JSON.stringify(receipts[0]) === JSON.stringify(receipts[1]) &&
        receipts[0].ok &&
        receipts[0].turnId === running.turnId,
      "duplicate_result",
    );
    first.socket.close(1000, "F1 probe");
    await wait(
      "socket_closed",
      () => one(".header-reconnect:enabled") && !one("textarea:enabled"),
    );
    await stage("stopping");
    // The outer native observer must prove completion after this closed stage
    // and before the restart stage. This delay alone proves no completion.
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await stage("restart");
    one<HTMLButtonElement>(".header-reconnect:enabled")!.click();
    await wait(
      "tool_restored",
      () =>
        logs.size === 2 &&
        one(".connection-state.is-ready") &&
        one("textarea:enabled") &&
        !one(".message-streaming") &&
        all(".message-assistant .message-body")
          .filter((el) => el.textContent?.trim())
          .at(-1)
          ?.textContent?.trim() === expected,
      60000,
    );
    const second = current();
    const open = second.of("session.open");
    check(
      open.length === 1 &&
        open[0].command.type === "session.open" &&
        open[0].command.sessionId === running.sessionId,
      "tool_open_group",
    );
    const replay = second.frames.find((f) =>
      f.events?.some(
        (e) =>
          e.type === "activity.updated" &&
          e.itemId === running.itemId &&
          e.payload.status === "completed",
      ),
    );
    const completed = replay?.events?.find(
      (e) =>
        e.type === "activity.updated" &&
        e.itemId === running.itemId &&
        e.payload.status === "completed",
    );
    check(
      replay?.ok &&
        replay.replayComplete &&
        completed &&
        completed.turnId === running.turnId &&
        completed.sessionId === running.sessionId &&
        completed.seq > running.seq,
      "tool_completion_replayed",
    );
    for (const requestId of [request.requestId, crypto.randomUUID()]) {
      const result = await second.query(command, requestId);
      check(
        result.ok &&
          result.turnId === running.turnId &&
          result.sessionId === running.sessionId,
        "tool_receipt_after_reconnect",
      );
    }
    const invalid = await second.query({
      type: "session.replay",
      historySource: "corax",
      sessionId: running.sessionId,
      lastSeq: Number.MAX_SAFE_INTEGER,
    });
    check(
      !invalid.ok &&
        invalid.error?.code === "event_replay_incomplete" &&
        !invalid.events,
      "tool_invalid_cursor",
    );
    one<HTMLButtonElement>(".activity-drawer-toggle")!.click();
    await wait("tool_projection", () =>
      one('.activity-list .activity-entry[data-status="completed"]'),
    );
    check(
      all('.activity-list .activity-entry[data-status="completed"]').filter(
        (e) => e.querySelector('[data-kind="command"]'),
      ).length === 1,
      "tool_projection_duplicate",
    );
    const starts = first.events.filter((e) => e.type === "turn.started");
    check(
      starts.length === 1 &&
        starts[0].turnId === running.turnId &&
        command.text === text &&
        command.main === "codex" &&
        command.selection?.id === "sunhub/gpt-6.3-astra" &&
        starts[0].payload.model === command.selection.id &&
        starts[0].payload.messageId === command.messageId,
      "tool_delivery",
    );
  };
}
