import type { CoraxCommand, CoraxCommandResultEnvelope } from "@corax/protocol";
import type { useRunnerConversation } from "../src/app/use-conversation.js";

type Api = ReturnType<typeof useRunnerConversation>;
type Wait = (key: string, predicate: () => unknown) => Promise<void>;
const reply = { version: 1, kind: "result", requestId: "controlled" } as const;
const cases = ["create", "reject", "uncertain", "failed", "late"] as const;
type Scenario = (typeof cases)[number];

export class PendingFirstSend {
  release?: () => void;
  readonly sessionId: string;
  constructor(
    readonly scenario: Scenario,
    session?: string,
  ) {
    this.sessionId = session ?? "clear-" + scenario;
  }
  private hold() {
    return new Promise<void>((resolve) => {
      this.release = resolve;
    });
  }
  async create(): Promise<CoraxCommandResultEnvelope> {
    if (this.scenario === "create") {
      await this.hold();
      return {
        ...reply,
        ok: false,
        error: { code: "provider_busy", message: "fixture" },
      };
    }
    return {
      ...reply,
      ok: true,
      sessionId: this.sessionId,
      threadId: "thread",
    };
  }
  async send(): Promise<CoraxCommandResultEnvelope> {
    if (this.scenario === "reject" || this.scenario === "uncertain")
      await this.hold();
    if (this.scenario === "failed")
      return {
        ...reply,
        ok: true,
        sessionId: this.sessionId,
        threadId: "thread",
        turnId: this.sessionId,
      };
    return {
      ...reply,
      ok: false,
      error: {
        code:
          this.scenario === "reject"
            ? "model_not_available"
            : "turn_start_uncertain",
        message: "fixture",
      },
    };
  }
}

type Client = {
  controlled?: PendingFirstSend;
  creates: number;
  requests: Extract<CoraxCommand, { type: "turn.send" }>[];
};

export async function verifyClearedDraft(
  get: () => Api,
  runner: Client,
  remote: string,
  wait: Wait,
) {
  const failures: Scenario[] = [];
  for (const scenario of cases) {
    const active = new PendingFirstSend(scenario);
    runner.controlled = active;
    const before = runner.requests.length;
    const creates = runner.creates;
    get().dispatch({ type: "reset" });
    await wait(
      "clear_reset_" + scenario,
      () => !get().conversation.sessionId && !get().isBusy && !get().draft,
    );
    get().mainAgent.choose(remote);
    const original = "original " + scenario;
    const edit = async (value: string) => {
      get().setDraft(value);
      await wait("clear_edit_" + scenario, () => get().draft === value);
    };
    await edit(original);
    await wait("clear_choice", () => get().mainAgent.selected === remote);
    const pending = get().sendTurn(original);
    try {
      await wait("clear_pending_" + scenario, () => {
        const api = get();
        if (!api.isBusy) return false;
        if (scenario === "late")
          return (
            api.conversation.turnStatus === "start_unknown" &&
            api.draft === original
          );
        if (scenario === "failed")
          return api.conversation.turnStatus === "running" && !api.draft;
        return (
          active.release &&
          !api.draft &&
          (scenario === "create" ||
            api.conversation.sessionId === active.sessionId)
        );
      });
      await edit("replacement");
      await edit("");
    } finally {
      active.release?.();
    }
    await pending;
    const created = scenario !== "create";
    const sent = runner.requests[before];
    if (created && !sent?.messageId)
      throw new Error("clear_message_id_" + scenario);
    if (
      runner.creates !== creates + 1 ||
      runner.requests.length !== before + Number(created) ||
      (created &&
        (sent?.main !== remote ||
          sent.sessionId !== active.sessionId ||
          sent.text !== original))
    )
      throw new Error("clear_dispatch_" + scenario);
    if (
      scenario === "late" ||
      scenario === "uncertain" ||
      scenario === "failed"
    ) {
      const emit = (type: "turn.started" | "turn.failed") =>
        get().dispatch({
          type: "runner_event",
          event: {
            version: 1,
            type,
            seq: get().conversation.lastSequence + 1,
            eventId: active.sessionId + type,
            sessionId: active.sessionId,
            threadId: "thread",
            turnId: active.sessionId,
            occurredAt: new Date().toISOString(),
            payload:
              type === "turn.started"
                ? {
                    messageId: sent.messageId,
                    status: "running",
                    source: "native",
                  }
                : { code: "command_failed" },
          },
        });
      if (scenario !== "failed") {
        await wait(
          "clear_unknown",
          () => get().conversation.turnStatus === "start_unknown",
        );
        emit("turn.started");
        await wait(
          "clear_started",
          () => get().conversation.turnStatus === "running",
        );
        if (get().draft) failures.push(scenario);
      }
      emit("turn.failed");
    }
    await wait("clear_terminal_" + scenario, () => !get().isBusy);
    // Let passive effects and a subsequent render settle before checking an empty input.
    await new Promise((resolve) => setTimeout(resolve, 40));
    if (get().draft && !failures.includes(scenario)) failures.push(scenario);
    if (get().draft) await edit("");
    if (
      created &&
      (get().mainAgent.selected !== remote ||
        get().conversation.sessionId !== active.sessionId)
    )
      throw new Error("clear_redirect_" + scenario);
    if (runner.requests.length !== before + Number(created))
      throw new Error("clear_resent");
  }
  runner.controlled = undefined;
  if (failures.length) throw new Error("clear_overwrite_" + failures.join("_"));
  await verifyEarlyTerminal(get, runner, remote, wait);
}

// A real turn may already be settled when the socket finally returns a rejection.
// The same response without a terminal is covered by verifyMainDefault.
async function verifyEarlyTerminal(
  get: () => Api,
  runner: Client,
  remote: string,
  wait: Wait,
) {
  const revived: string[] = [];
  for (const status of ["completed", "interrupted", "failed"] as const) {
    const sessionId = "early-" + status;
    const active = new PendingFirstSend("reject", sessionId);
    const turnId = "observed-" + status;
    const text = "already sent " + status;
    runner.controlled = active;
    const start = runner.requests.length;
    const creates = runner.creates;
    get().dispatch({ type: "reset" });
    await wait(
      "early_blank",
      () => !get().isBusy && !get().conversation.sessionId && !get().draft,
    );
    get().mainAgent.choose(remote);
    get().setDraft(text);
    await wait(
      "early_ready",
      () => get().draft === text && get().mainAgent.selected === remote,
    );
    let observedError: Api["conversation"]["error"];
    const submitting = get().sendTurn(text);
    try {
      await wait(
        "early_pending",
        () =>
          active.release &&
          get().conversation.sessionId === active.sessionId &&
          !get().draft,
      );
      const sent = runner.requests[start];
      if (
        !sent?.messageId ||
        sent.main !== remote ||
        sent.text !== text ||
        sent.sessionId !== active.sessionId
      )
        throw new Error("early_send");
      const event = (
        type:
          | "turn.started"
          | "turn.completed"
          | "turn.failed"
          | "turn.interrupted",
        payload: Record<string, unknown>,
      ) =>
        get().dispatch({
          type: "runner_event",
          event: {
            version: 1,
            type,
            sessionId: active.sessionId,
            threadId: "thread",
            turnId,
            eventId: sessionId + type,
            seq: get().conversation.lastSequence + 1,
            occurredAt: new Date().toISOString(),
            payload,
          },
        });
      event("turn.started", {
        messageId: sent.messageId,
        status: "running",
        source: "native",
      });
      await wait(
        "early_started",
        () =>
          get().conversation.turnId === turnId &&
          get().conversation.confirmedMessageId === sent.messageId,
      );
      event(
        `turn.${status}`,
        status === "failed"
          ? { code: "command_failed" }
          : status === "completed"
            ? { main: remote }
            : {},
      );
      await wait(
        "early_terminal",
        () =>
          get().conversation.turnStatus === status &&
          !get().isBusy &&
          (status !== "failed" || get().draft === text),
      );
      observedError = get().conversation.error;
    } finally {
      active.release?.();
      await submitting;
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    const current = get();
    if (current.conversation.error !== observedError)
      throw new Error("early_error_" + status);
    if (
      current.conversation.turnStatus !== status ||
      current.conversation.sessionId !== active.sessionId ||
      current.mainAgent.selected !== remote ||
      runner.creates !== creates + 1 ||
      runner.requests.length !== start + 1
    )
      throw new Error("early_ownership_" + status);
    if (current.draft !== (status === "failed" ? text : ""))
      revived.push(status);
  }
  runner.controlled = undefined;
  if (revived.length) throw new Error("early_revived_" + revived.join("_"));
}
