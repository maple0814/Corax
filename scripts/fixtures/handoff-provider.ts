// Used only by the fixed desktop history smoke; no store, vault or HTTP transport.
import {
  defaultPolicy,
  remoteRef,
  type AgentPolicy,
  type ProviderCommand,
} from "@corax/protocol";
import { Providers } from "../../apps/runner/src/providers/service.js";
import { ProviderFailure } from "../../apps/runner/src/providers/compatible.js";
import type { ToolHandoff } from "../../apps/runner/src/providers/handoff-tool.js";
const id = "00000000-0000-4000-8000-000000000001";
const model = "fixture-text";
const provider = {
  id,
  name: "Fixture B",
  baseUrl: "https://fixture.invalid",
  models: [model],
};
const ref = remoteRef(id, model);
export class HandoffProvider extends Providers {
  private calls = 0;
  constructor() {
    super(undefined);
  }
  private selected: AgentPolicy = { ...defaultPolicy };
  override policy(next?: AgentPolicy) {
    if (next) this.selected = structuredClone(next);
    return structuredClone(this.selected);
  }
  override settings() {
    return { providers: [provider], pending: false, plan: "", exec: "" };
  }
  override async command(cmd: ProviderCommand) {
    if (cmd.action === "list")
      return { ok: true as const, providers: this.settings() };
    return {
      ok: false as const,
      error: { code: "provider_rejected", message: "provider_rejected" },
    };
  }
  override async respond(
    target: string,
    prompt: string,
    signal: AbortSignal,
  ): Promise<never> {
    signal.throwIfAborted();
    if (
      target !== ref ||
      !prompt.endsWith("CORAX_TRANSFER_F1") ||
      !prompt.includes("本地同组续聊成功") ||
      !prompt.includes("核对重复回调") ||
      /PRIVATE_|FAILED_ANSWER/.test(prompt)
    )
      throw new ProviderFailure("provider_rejected");
    this.calls++;
    throw new ProviderFailure("provider_network");
  }
  override async handoffResponse(
    target: string,
    transfer: ToolHandoff,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    if (
      target !== ref ||
      this.calls !== 1 ||
      transfer.question !== "CORAX_TRANSFER_F1" ||
      !transfer.summary.includes("本地同组续聊成功") ||
      !transfer.summary.includes("核对重复回调") ||
      transfer.summary.split("CORAX_TRANSFER_F1").length !== 2 ||
      /PRIVATE_|FAILED_ANSWER/.test(transfer.summary)
    )
      throw new ProviderFailure("provider_rejected");
    this.calls++;
    const first = { model, usage: { input: 9, output: 2, total: 11 } };
    transfer.onRead(first);
    return {
      text: "文本实例已接收",
      responses: [first, { model, usage: null }],
    };
  }
  verify() {
    if (this.calls !== 2) throw new Error("unexpected_dispatch_count");
  }
}
