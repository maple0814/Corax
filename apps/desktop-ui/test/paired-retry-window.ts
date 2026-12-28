import type { observeDelegation } from "./delegation-window.js";

// The button sends the only retry. Compare both reconnect replies with the live wire.
export async function retryPairedGuard(
  probe: ReturnType<typeof observeDelegation>,
  entry: (step: string, attempt: number) => HTMLButtonElement | undefined,
  wait: (name: string, predicate: () => unknown) => Promise<void>,
  stage: (name: string) => Promise<void>,
) {
  const { intervention, commands, replay, events } = probe;
  if (!intervention || replay.length !== 7) throw Error("cold_open");
  const { sockets, missed } = intervention;
  const session = replay[0].sessionId;
  const one = (selector: string) =>
    document.querySelector<HTMLButtonElement>(selector);
  const retry = () =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        ".instance-detail .attempt-actions button:enabled",
      ),
    ].find((b) => b.textContent === "停止后重试");
  const detail = () => one(".instance-detail > small")?.textContent?.trim();
  const first = events.find(
    (e) =>
      e.type === "run.fact" &&
      e.payload.stepId === "guard" &&
      e.payload.state === "bound",
  )?.payload;
  if (!first?.callId || first.attempt !== 1 || entry("guard", 2))
    throw Error("original_guard");
  entry("guard", 1)!.click();
  await wait("original_selected", () => detail() === first.callId && retry());
  async function reconnect(page: number) {
    const socket = [...sockets][page - 1];
    socket.close(1000, "fixture");
    await wait(
      "offline",
      () =>
        one(".header-reconnect") &&
        socket.readyState === WebSocket.CLOSED &&
        !retry(),
    );
    one(".header-reconnect")!.click();
    await wait(
      "reconnected",
      () => sockets.size === page + 1 && intervention!.received(),
    );
    intervention!.verify(page, session);
  }
  await reconnect(1);
  await wait("retry_enabled", () => detail() === first.callId && retry());
  if (commands.some((c) => c.type === "attempt.retry") || events.length !== 6)
    throw Error("early_retry");
  await stage("stopping");
  retry()!.click();
  await wait("lost_graph", () => missed.at(-1)?.type === "workflow.graph");
  if (
    missed.length !== 12 ||
    missed[0].seq !== 14 ||
    missed[0].payload.state !== "stopping" ||
    missed[0].payload.detail !== "retry_requested" ||
    missed.filter((e) => e.type === "run.fact").length !== 11 ||
    entry("guard", 2)
  )
    throw Error("retry_gap");
  await reconnect(2);
  await wait(
    "retry_restored",
    () =>
      entry("guard", 2) && entry("guard", 1) && entry("notify", 1) && !retry(),
  );
  const retries = commands.filter((c) => c.type === "attempt.retry");
  const command = retries[0];
  if (
    retries.length !== 1 ||
    command.type !== "attempt.retry" ||
    command.stepId !== "guard" ||
    command.attempt !== 1 ||
    command.sessionId !== session ||
    command.runId !== first.runId ||
    command.revisionId !== first.revisionId ||
    command.hash !== first.hash
  )
    throw Error("retry_scope");
  entry("guard", 1)!.click();
  await wait("old_instance", () => detail() === first.callId);
  if (one(".instance-detail .api-response-receipts dd") || retry())
    throw Error("receipt_leak");
  await stage("monitor");
}
