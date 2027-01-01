import type {
  ApiResponseReceipt,
  Handoff,
  ModelSelection,
} from "@corax/protocol";
import { ProviderFailure } from "../providers/compatible.js";
import type { CompletionResult, PublishText } from "../providers/compatible.js";
import type { Providers } from "../providers/service.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { sameBinding } from "./resume-binding.js";

export type RemoteTurn = (
  prompt: string,
  signal: AbortSignal,
  onRead: (firstResponse: ApiResponseReceipt) => void,
  publish: PublishText,
) => Promise<CompletionResult>;

export function remoteTurn(
  providers: Providers,
  ref: string,
  question: string,
  scope: {
    transfer?: Handoff;
    chat?: Omit<import("../codex/relay.js").RelayChat, "check">;
    tool: boolean;
    planning: boolean;
    selection?: ModelSelection;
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
  return async (prompt, signal, onRead, publish) => {
    const onDelta: PublishText = (delta, sample) => {
      check();
      publish(delta, sample);
    };
    check();
    if (!scope.tool) {
      const response = await providers.respond(
        ref,
        prompt,
        signal,
        scope.planning ? undefined : onDelta,
        scope.selection?.effort,
        !scope.planning,
        scope.chat && { ...scope.chat, check },
      );
      check();
      return response;
    }
    // The first request must not include even the redacted, assembled prompt.
    if (!scope.transfer?.summary || scope.transfer.target !== ref)
      throw new ProviderFailure("binding_changed");
    const text = await providers.handoffResponse(
      ref,
      {
        question,
        summary: scope.transfer.summary,
        onDelta,
        onRead: (receipt) => {
          check();
          onRead(receipt);
        },
        reasoningEffort: scope.selection?.effort,
      },
      signal,
    );
    check();
    return text;
  };
}
