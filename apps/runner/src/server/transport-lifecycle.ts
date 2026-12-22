import type { Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";

export type TransportStopResult = {
  websocketStopped: boolean;
  listenerStopped: boolean;
  failures: string[];
};

export async function stopRunnerTransport(options: {
  websocket: WebSocketServer;
  server: Server;
  clients: ReadonlySet<{ socket: WebSocket }>;
  timeoutMs?: number;
}): Promise<TransportStopResult> {
  const timeoutMs = options.timeoutMs ?? 1_000;
  const result: TransportStopResult = {
    websocketStopped: false,
    listenerStopped: false,
    failures: [],
  };

  try {
    for (const client of options.clients)
      client.socket.close(1001, "Corax runner shutting down");
    await new Promise<void>((resolve) => {
      let settled = false;
      let hardLimit: NodeJS.Timeout | undefined;
      const finish = (): void => {
        clearTimeout(hardLimit);
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const timer = setTimeout(() => {
        for (const client of options.clients) client.socket.terminate();
        result.failures.push("websocket: close timed out; manifest retained");
        hardLimit = setTimeout(finish, timeoutMs);
      }, timeoutMs);
      options.websocket.close(() => {
        result.websocketStopped = true;
        clearTimeout(timer);
        finish();
      });
    });
  } catch (error) {
    result.failures.push(
      `websocket: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }

  try {
    await new Promise<void>((resolve) => {
      let settled = false;
      let hardLimit: NodeJS.Timeout | undefined;
      const finish = (): void => {
        clearTimeout(hardLimit);
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const timer = setTimeout(() => {
        result.failures.push("http: close timed out; manifest retained");
        options.server.closeAllConnections?.();
        hardLimit = setTimeout(finish, timeoutMs);
      }, timeoutMs);
      options.server.close((error) => {
        clearTimeout(timer);
        if (
          error &&
          (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING"
        ) {
          result.failures.push(`http: ${error.message}`);
        } else {
          result.listenerStopped = true;
        }
        finish();
      });
    });
  } catch (error) {
    result.failures.push(
      `http: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }

  return result;
}
