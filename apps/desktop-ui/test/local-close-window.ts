import { createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import type { CoraxCommand, CoraxCommandResultEnvelope } from "@corax/protocol";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { CoraxRunnerClient } from "../src/runner/client.js";

// Only the first refusal is injected. The successful close and replay use the
// same desktop transport, session queue and workspace database as the app.
class WindowClient extends CoraxRunnerClient {
  closes = 0;
  override async command(
    command: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    if (command.type === "session.close") {
      if (command.historySource !== "corax")
        throw new Error("missing_local_close");
      if (++this.closes === 1)
        return {
          kind: "result",
          version: 1,
          requestId: "refusal",
          ok: false,
          error: { code: "turn_active", message: "fixture" },
        };
    }
    if (command.type === "turn.send" || command.type.startsWith("history."))
      throw new Error("unexpected_local_dispatch");
    return super.command(command);
  }
}

export async function verifyLocalClose(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("local_close_scope");
  const seed = new CoraxRunnerClient();
  const client = new WindowClient();
  const root = createRoot(document.createElement("div"));
  let api!: ReturnType<typeof useRunnerConversation>;
  function Form() {
    const value = useRunnerConversation(client);
    useLayoutEffect(() => {
      api = value;
      committed();
    });
    return null;
  }
  try {
    await seed.connect();
    if (
      !/\/\.corax\/dev\/dev-window-probe-[a-f0-9-]{36}\/workspace$/.test(
        seed.workspace ?? "",
      ) ||
      (await seed.command({ type: "session.list" })).sessions?.length !== 0
    )
      throw new Error("local_close_workspace");
    const { sessionId, threadId } = await seed.command({
      type: "session.create",
      historySource: "corax",
    });
    if (
      !sessionId ||
      !threadId ||
      !(await seed.command({ type: "session.close", sessionId })).ok
    )
      throw new Error("local_close_seed");
    const before = await seed.command({ type: "session.list" });
    if (before.sessions?.length !== 1 || before.sessions[0].status !== "closed")
      throw new Error("local_close_seed_state");
    const restored = () =>
      api?.runnerState === "ready" &&
      api.workspace === seed.workspace &&
      api.conversation.sessionId === sessionId &&
      api.conversation.threadId === threadId &&
      api.conversation.continuation === "local" &&
      !!api.conversation.lastCloseEvent;
    root.render(createElement(Form));
    await wait("local_close_open", restored);
    const last = api.conversation.lastSequence;
    api.setDraft("retained draft");
    await wait("local_close_edit", () => api.draft === "retained draft");
    await api.newConversation();
    await wait(
      "local_close_denied",
      () =>
        restored() &&
        api.conversation.error === "waitForTurn" &&
        api.draft === "retained draft",
    );
    const stale = api.newConversation;
    await api.newConversation();
    await wait(
      "local_close_blank",
      () =>
        api.runnerState === "ready" &&
        !api.conversation.sessionId &&
        !api.draft,
    );
    await stale();
    await api.openSession(sessionId);
    await wait(
      "local_close_return",
      () => restored() && api.draft === "retained draft",
    );
    const after = await seed.command({ type: "session.list" });
    if (
      client.closes !== 2 ||
      last !== api.conversation.lastSequence ||
      JSON.stringify(before.sessions) !== JSON.stringify(after.sessions)
    )
      throw new Error("local_close_history_changed");
  } finally {
    root.unmount();
    seed.disconnect();
  }
}
