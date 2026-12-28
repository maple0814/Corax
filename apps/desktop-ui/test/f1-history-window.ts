// Only the explicit F1 window imports this fixture. The five blank groups are
// list preparation through the public API and never request a model turn.
type Wait = (name: string, predicate: () => unknown) => Promise<void>;
type LocalCreate = () => Promise<{ sessionId: string; threadId: string }>;
const rows = () => [
  ...document.querySelectorAll<HTMLButtonElement>(".thread-item"),
];
const more = () =>
  document.querySelector<HTMLButtonElement>(
    ".history-pagination button:enabled",
  );
const labels = () => rows().map((row) => row.querySelector("strong")?.title);

export function f1HistoryWindow(wait: Wait, readChat: () => string[]) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const check = (ok: unknown, code: string) => {
    if (!ok) throw Error(code);
  };
  const selected = () =>
    rows().findIndex((row) => row.getAttribute("aria-current") === "page");
  async function prepare(create: LocalCreate, main: string, thread: string) {
    const ids = new Set([main]),
      threads = new Set([thread]);
    const created: { sessionId: string; threadId: string }[] = [];
    const chat = JSON.stringify(readChat());
    for (let i = 0; i < 5; i++) {
      const result = await create();
      check(
        result.sessionId &&
          result.threadId &&
          !ids.has(result.sessionId) &&
          !threads.has(result.threadId),
        "history_prepare_identity",
      );
      ids.add(result.sessionId);
      threads.add(result.threadId);
      created.push({ sessionId: result.sessionId, threadId: result.threadId });
    }
    check(JSON.stringify(readChat()) === chat, "history_prepare_selection");
    return created;
  }
  function recentLabels() {
    const recent = labels();
    check(
      new Set(recent).size === 5 && recent.every(Boolean),
      "history_recent_identity",
    );
    return recent;
  }
  async function selectEarlier(
    recent: (string | undefined)[],
    restored: () => boolean,
  ) {
    more()!.click();
    await wait(
      "expanded_history",
      () => rows().length === 6 && selected() === 0 && !!more(),
    );
    check(
      new Set(labels()).size === 6 &&
        labels().slice(0, 5).join() === recent.join(),
      "history_expanded_order",
    );
    check(!rows()[5].disabled, "earlier_history_disabled");
    rows()[5].click();
    await wait(
      "earlier_history_selected",
      () =>
        selected() === 5 &&
        !!document.querySelector(".connection-state.is-ready") &&
        restored(),
    );
    const chat = JSON.stringify(readChat());
    more()!.click();
    await wait(
      "collapsed_history",
      () =>
        rows().length === 5 &&
        selected() === -1 &&
        !!document.querySelector("#earlier-current-thread"),
    );
    check(
      labels().join() === recent.join() && JSON.stringify(readChat()) === chat,
      "history_collapsed_selection",
    );
  }
  async function openEarlier() {
    const chat = JSON.stringify(readChat());
    await wait("five_history_rows", () => rows().length === 5 && !!more());
    check(
      selected() === -1 && document.querySelector("#earlier-current-thread"),
      "history_current_hidden",
    );
    const recent = recentLabels();
    rows()[0].click();
    await wait(
      "recent_blank_selected",
      () =>
        selected() === 0 &&
        !!document.querySelector(".connection-state.is-ready") &&
        readChat().length === 0,
    );
    await selectEarlier(recent, () => JSON.stringify(readChat()) === chat);
  }
  async function openColdEarlier(restored: () => boolean) {
    await wait(
      "cold_recent_history",
      () =>
        rows().length === 5 &&
        selected() === 0 &&
        !!more() &&
        !!document.querySelector(".connection-state.is-ready") &&
        readChat().length === 0,
    );
    await selectEarlier(recentLabels(), restored);
  }
  return { prepare, openEarlier, openColdEarlier };
}
