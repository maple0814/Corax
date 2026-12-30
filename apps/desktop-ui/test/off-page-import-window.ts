import { createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { FollowClient } from "./follow-model-window.js";

// Simulate an explicit import receipt with no new history.imported event.
export async function verifyOffPageImport(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("off_page_import_scope");
  const runner = new FollowClient(["A", "B"]);
  const root = createRoot(document.createElement("div"));
  let api!: ReturnType<typeof useRunnerConversation>;
  function Form() {
    const value = useRunnerConversation(runner);
    useLayoutEffect(() => {
      api = value;
      committed();
    });
    return null;
  }
  const id = "local-000";
  const requests = runner.history.requests;
  const opened = () => requests.filter((r) => r.type === "session.open");
  const older = () => api.sessions.find((s) => s.id === id);
  const reload = async (title: string) => {
    const before = requests.length;
    await api.reloadConversation(id, () => true, title);
    await wait(
      "import_sixth",
      () =>
        api.conversation.sessionId === id && older()?.importedTitle === title,
    );
    const [head, open, transcript] = requests.slice(before);
    if (
      requests.length !== before + 3 ||
      head?.type !== "session.list" ||
      head.page?.limit !== 5 ||
      head.page.before ||
      open?.type !== "session.open" ||
      open.historySource !== "corax" ||
      open.sessionId !== id ||
      transcript?.type !== "session.transcript" ||
      transcript.sessionId !== id ||
      api.conversation.continuation !== "local" ||
      api.sessions.length !== 6
    )
      throw new Error(
        `import_sixth_requests_${requests.length - before}_${head?.type ?? "none"}_${open?.type ?? "none"}_${transcript?.type ?? "none"}`,
      );
  };
  try {
    root.render(createElement(Form));
    await wait(
      "import_five",
      () => api?.runnerState === "ready" && api.sessions.length === 5,
    );
    if (older()) throw new Error("import_cached_early");
    await api.reloadConversation(id, () => false, "stale");
    if (opened().length !== 1 || older()) throw new Error("import_stale");
    await reload("Original");
    const number = older()!.number;
    if (!api.sessionPage.more || !api.sessionPage.firstPageOnly)
      throw new Error("import_skipped_page");
    api.setDraft("keep in sixth");
    await wait("import_draft", () => api.draft === "keep in sixth");
    await api.loadMoreSessions();
    await wait("import_expand", () => !api.sessionPage.more);
    await reload("Changed");
    if (
      api.draft !== "keep in sixth" ||
      older()?.number !== number ||
      api.sessionPage.more ||
      new Set(api.sessions.map((row) => row.id)).size !== 6 ||
      runner.sends.length ||
      runner.previews.length ||
      runner.unexpected.length
    )
      throw new Error("import_sixth_identity");
  } finally {
    root.unmount();
  }
}
