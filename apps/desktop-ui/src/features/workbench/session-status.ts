import type { CoraxCommandResult } from "@corax/protocol";
import type { CoraxRunnerClient } from "../../runner/client.js";

// Idle MCP and relay cleanup can finish without another conversation event.
export function watchSessionStatus(
  runner: Pick<CoraxRunnerClient, "connectionGuard" | "command">,
  sessionId: string,
  threadId: string,
  running: boolean,
  publish: (result?: CoraxCommandResult) => void,
) {
  const connected = runner.connectionGuard();
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  async function refresh() {
    if (!active || !connected()) return;
    try {
      const result = await runner.command({
        type: "session.status",
        sessionId,
      });
      if (!active || !connected()) return;
      if (
        !result.ok ||
        result.sessionId !== sessionId ||
        result.threadId !== threadId
      ) {
        publish();
        return;
      }
      publish(result);
      failures = 0;
      const status = result.runtime;
      if (!status || (!running && status.reclaim === "ready")) return;
      const delay =
        running ||
        status.backgroundTasks ||
        status.childAgents ||
        status.mcpSessions
          ? 2500
          : 10000;
      timer = setTimeout(refresh, delay);
    } catch {
      if (!active || !connected()) return;
      publish();
      if (++failures <= 3) timer = setTimeout(refresh, 5000 * failures);
    }
  }
  void refresh();
  return () => {
    active = false;
    clearTimeout(timer);
  };
}
