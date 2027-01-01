import {
  digestText,
  handoffTool,
  isRemoteRef,
  type CoraxCommandResult,
  type Handoff,
  type HandoffCommand,
} from "@corax/protocol";

type Choice = boolean | typeof handoffTool;
export type Review = {
  preview: Handoff;
  toolAvailable: boolean;
  resolve: (value: Choice) => void;
};

// Each selection owns at most one preview and its pending confirmation.
export class HandoffDecision {
  private epoch = 0;
  private cancel?: () => void;
  invalidate() {
    this.epoch++;
    this.cancel?.();
    this.cancel = undefined;
  }
  async request(
    command: HandoffCommand,
    load: (command: HandoffCommand) => Promise<CoraxCommandResult>,
    connected: () => boolean,
    show: (review: Review | undefined) => void,
    allowTool = false,
  ) {
    this.invalidate();
    const epoch = this.epoch;
    const current = () => epoch === this.epoch && connected();
    if (!current()) return;
    // Retire the local wait, not the Runner RPC. The race still observes a
    // late rejection without keeping the composer locked until it arrives.
    const retired = new Promise<undefined>((resolve) => {
      this.cancel = () => resolve(undefined);
    });
    let result;
    try {
      result = await Promise.race([retired, load(command)]);
    } catch (error) {
      if (current()) throw error;
      return;
    } finally {
      if (epoch === this.epoch) this.cancel = undefined;
    }
    if (!result || !current()) return;
    const preview = result.handoff;
    if (
      !result.ok ||
      result.sessionId !== command.sessionId ||
      preview?.target !== command.target
    )
      throw new Error(result.error?.code ?? "binding_changed");
    if (preview.live) {
      if (
        !command.continuation ||
        preview.summary ||
        preview.truncated ||
        !preview.throughSeq
      )
        throw Error("binding_changed");
      return { main: command.target, handoff: preview.digest };
    }
    const toolDigest =
      allowTool &&
      isRemoteRef(command.target) &&
      preview.summary &&
      preview.throughSeq > 0 &&
      digestText(result.handoffToolDigest) &&
      result.handoffToolDigest !== preview.digest
        ? result.handoffToolDigest
        : undefined;
    const accepted = await new Promise<Choice>((resolve) => {
      this.cancel = () => resolve(false);
      show({ preview, toolAvailable: !!toolDigest, resolve });
    });
    if (epoch !== this.epoch) return;
    this.cancel = undefined;
    show(undefined);
    if (!current()) return;
    if (accepted === handoffTool) {
      if (!toolDigest) throw new Error("capability_unavailable");
      return {
        main: command.target,
        handoff: toolDigest,
        handoffTool,
      } as const;
    }
    return accepted === true
      ? { main: command.target, handoff: preview.digest }
      : false;
  }
}
