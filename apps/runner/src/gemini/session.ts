import { randomUUID } from "node:crypto";
import { sessionGateway, type ClaudeBinding } from "../claude/gateway.js";
import { ProviderFailure } from "../providers/compatible.js";
import { openGemini, type GeminiTurn } from "./runtime.js";
export type GoogleInput = {
  binding: ClaudeBinding;
  turn: Omit<GeminiTurn, "key" | "signal" | "model">;
  prompt: string;
};
function parameters(
  input: GoogleInput,
  proxy: Awaited<ReturnType<typeof sessionGateway>>,
): GeminiTurn {
  return {
    ...input.turn,
    check: input.binding.check,
    model: input.binding.model,
    gateway: proxy.base,
    key: proxy.token,
    signal: input.binding.activeSignal,
  };
}
export async function openGoogleSession(first: GoogleInput) {
  const receipt = first.turn.assets?.planClaudeAsset(
    "loopback_listener",
    "127.0.0.1",
    "gemini",
  );
  const proxy = await sessionGateway("gemini");
  try {
    receipt?.("created", { address: proxy.base, pid: process.pid });
    const runtime = await openGemini(parameters(first, proxy));
    return {
      alive: runtime.alive,
      async send(input: GoogleInput) {
        const marker = "[corax-turn:" + randomUUID() + "]";
        const lease = proxy.activate(input.binding, marker);
        try {
          const output = await runtime.send(
            parameters(input, proxy),
            marker + "\n" + input.prompt,
          );
          if (!lease.delivered())
            throw new ProviderFailure("provider_response");
          return output;
        } finally {
          lease.end();
        }
      },
      async close() {
        try {
          await runtime.close();
        } finally {
          await proxy.close();
          receipt?.("removed");
        }
      },
    };
  } catch (error) {
    await proxy.close();
    receipt?.("removed");
    throw error;
  }
}
