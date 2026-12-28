import type { ApiResponseReceipt, Handoff } from "@corax/protocol";
import { ProviderFailure } from "../providers/compatible.js";
import type { CompletionResult } from "../providers/compatible.js";
import type { Providers } from "../providers/service.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { sameBinding } from "./resume-binding.js";

export type RemoteTurn = (
  prompt: string,
  signal: AbortSignal,
  onRead: (firstResponse: ApiResponseReceipt) => void,
) => Promise<CompletionResult>;

export function remoteTurn(
  providers: Providers,
  ref: string,
  question: string,
  scope: {
    transfer?: Handoff;
    tool: boolean;
    current: () => boolean;
    bindings: PersistenceStore["bindings"];
    sessionId: string;
  },
): RemoteTurn {
  const latest = () => scope.bindings?.latest(scope.sessionId);
  const expected = latest();
  const check = () => {
    const actual = latest();
    if (
      !scope.current() ||
      (expected ? !sameBinding(actual, expected) : !!actual)
    )
      throw new ProviderFailure("binding_changed");
  };
  if (!scope.tool)
    return async (prompt, signal) => {
      check();
      const response = await providers.respond(ref, prompt, signal);
      check();
      return response;
    };
  // The first request must not include even the redacted, assembled prompt.
  return async (_, signal, onRead) => {
    if (!scope.transfer?.summary || scope.transfer.target !== ref)
      throw new ProviderFailure("binding_changed");
    check();
    const text = await providers.handoffResponse(
      ref,
      {
        question,
        summary: scope.transfer.summary,
        onRead: (receipt) => {
          check();
          onRead(receipt);
        },
      },
      signal,
    );
    check();
    return text;
  };
}
