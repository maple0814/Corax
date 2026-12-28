import type {
  CoraxCommandResult,
  Implementation,
  SourceDiffRequest,
} from "@corax/protocol";
// Debug-only. Reopen through the mounted sidebar so we can compare the
// session.open and session.replay receipts with the live follow-up events.
type Wait = (name: string, predicate: () => unknown) => Promise<void>;
const one = (s: string) => document.querySelector<HTMLButtonElement>(s);
const count = (s: string) => document.querySelectorAll(s).length;
export async function reopenPayment(wait: Wait) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const restored = () =>
    count(".thread-item") === 1 &&
    one('.thread-item[aria-current="page"]') &&
    one("textarea:enabled") &&
    one(".message-user")?.textContent?.includes("请核对支付回调的实现。") &&
    one(".message-assistant")?.textContent?.includes(
      "请核对首次入账与重复回调。",
    ) &&
    one(".model-picker-button span")?.textContent === "Codex · fixture";
  const done = one(".done-heading");
  if (done?.getAttribute("aria-expanded") === "false" && !done.disabled)
    done.click();
  await wait("first_restored", restored);
  one(".sidebar-new-thread:enabled")!.click();
  await wait(
    "scratch",
    () =>
      count(".thread-item") === 1 &&
      !one(".thread-item[aria-current], .message-user, .message-assistant") &&
      one("textarea:enabled"),
  );
  one(".thread-item")!.click();
  await wait("first_reopened", restored);
}

export function verifyPaymentReplay(
  opened?: CoraxCommandResult,
  page?: CoraxCommandResult,
) {
  if (
    !opened?.ok ||
    opened.continuation !== "local" ||
    opened.readOnly !== false ||
    !page?.ok ||
    !page.replayComplete ||
    page.events?.length !== 10 ||
    !page.events.every(
      (e) => e.sessionId === opened.sessionId && e.threadId === opened.threadId,
    )
  )
    throw Error("payment_replay");
  return page.events;
}

export async function verifyPaymentDiff(
  wait: Wait,
  resumed: boolean,
  a: Implementation,
  b: Implementation,
  guard: string,
  traffic: () => { commands: SourceDiffRequest[]; result?: CoraxCommandResult },
) {
  const check = (ok: unknown, reason: string) => {
    if (!ok) throw Error(reason);
  };
  const output = () =>
    one(".implementation-panel pre[role=status]")?.textContent;
  await wait("source_diff", () =>
    resumed
      ? output()?.includes(
          "未能取得两版源码。重启、关闭对话或旧版本移出缓存后，仍可对比静态节点。",
        )
      : one(".source-diff pre"),
  );
  const diff = traffic().commands.at(-1);
  const comparison = traffic().result;
  check(
    traffic().commands.length === 1 &&
      diff !== undefined &&
      diff.sessionId === a.sessionId &&
      diff.previous === a.id &&
      diff.id === b.id &&
      diff.node === 7,
    "diff_target",
  );
  if (resumed)
    check(
      comparison?.ok === false &&
        comparison.error?.code === "diff_unavailable" &&
        !("sourceDiff" in comparison) &&
        !("sourceLine" in comparison) &&
        !one(".source-diff") &&
        !output()?.includes(guard),
      "diff_after_restart",
    );
  else
    check(
      comparison?.ok &&
        comparison.sourceDiff?.id === b.id &&
        comparison.sourceDiff?.previous === a.id &&
        output()
          ?.split("\n")
          .some((line) => line.startsWith("+ 4 [LF]") && line.includes(guard)),
      "diff_direction",
    );
}
