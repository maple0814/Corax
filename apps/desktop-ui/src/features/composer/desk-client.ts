import { useCallback } from "react";
import {
  isDeskRequest,
  isDeskResult,
  type DeskRequest,
  type DeskResult,
} from "@corax/protocol";
import type { CoraxRunnerClient } from "../../runner/client.js";
export type CallDesk = <T extends DeskRequest>(
  request: T,
) => Promise<Extract<DeskResult, { kind: T["kind"] }>>;
export function useDeskClient(runner: CoraxRunnerClient, scope: string) {
  return useCallback(
    async <T extends DeskRequest>(request: T) => {
      if (!scope || !isDeskRequest(request)) throw Error("desk_invalid");
      const current = runner.connectionGuard();
      const response = await runner.command({ type: "desk.action", request });
      if (
        !current() ||
        !response.ok ||
        !isDeskResult(response.desk) ||
        response.desk.kind !== request.kind
      )
        throw Error(response.error?.code ?? "desk_unavailable");
      return response.desk as Extract<DeskResult, { kind: T["kind"] }>;
    },
    [runner, scope],
  );
}
