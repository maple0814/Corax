import type { HistoryClient } from "./local-history-client.js";
import type { Text } from "../src/app/workbench.js";

type Wait = (key: string, predicate: () => unknown) => Promise<void>;
export async function verifyMessageSearch(
  host: HTMLElement,
  runner: HistoryClient,
  wait: Wait,
  t: Text,
) {
  const input = host.querySelector<HTMLInputElement>(".history-filter")!;
  const button = (name: string) => host.querySelector<HTMLButtonElement>(name);
  const hit = () => button(".message-hit");
  const count = () =>
    runner.requests.filter((r) => r.type === "session.search").length;
  const prior = runner.requests.length;
  const enter = (init: KeyboardEventInit = {}) =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  async function type(text: string) {
    input.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "lookup_changed",
      () =>
        !button(".message-lookup") &&
        button(".lookup-start")?.textContent === t("searchMyMessages"),
    );
  }
  const searches = count();
  await type("page");
  enter({ isComposing: true });
  enter({ ctrlKey: true });
  enter({ repeat: true });
  if (count() !== searches) throw Error("lookup_implicit");
  enter();
  await wait(
    "lookup_partial",
    () =>
      button(".message-lookup [role=status]")?.textContent ===
      t("messageLookupPartial"),
  );
  runner.failLookup = true;
  button(".lookup-next")!.click();
  await wait(
    "lookup_error",
    () =>
      button(".message-lookup [role=alert]")?.textContent ===
      t("messageLookupFailed"),
  );
  button(".lookup-next")!.click();
  await wait("lookup_retry", () => hit() && !button(".lookup-next"));
  const bounds = hit()!.getBoundingClientRect();
  if (
    bounds.width <= 0 ||
    bounds.left < 0 ||
    bounds.right > innerWidth + 1 ||
    !hit()!.querySelector("time") ||
    count() !== searches + 3
  )
    throw Error("lookup_size_or_requests");
  button(".lookup-heading button")!.click();
  await wait(
    "lookup_back",
    () => !hit() && document.activeElement === input && input.value === "page",
  );
  runner.holdLookup = true;
  runner.releaseLookup = undefined;
  button(".lookup-start")!.click();
  await wait(
    "lookup_held",
    () => runner.releaseLookup && button(".message-lookup"),
  );
  await type("empty");
  runner.holdLookup = false;
  enter();
  await wait(
    "lookup_empty",
    () =>
      button(".message-lookup [role=status]")?.textContent ===
      t("noMessageMatches"),
  );
  const release = runner.releaseLookup as (() => void) | undefined;
  release!();
  await wait("lookup_old_returned", () => runner.lookupReturned);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  if (
    hit() ||
    runner.requests.slice(prior).some((r) => r.type !== "session.search")
  )
    throw Error("lookup_late");
  await type("支付回调");
  enter();
  await wait("lookup_old_question", () =>
    hit()?.textContent?.includes("支付回调"),
  );
  input.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      cancelable: true,
    }),
  );
  if (document.activeElement !== hit()) throw Error("lookup_focus");
  if (hit()!.disabled) throw Error("lookup_selected_hit_disabled");
  hit()!.click();
  await wait(
    "lookup_opened",
    () =>
      !input.value &&
      !hit() &&
      runner.requests
        .slice(prior)
        .some(
          (request) =>
            request.type === "session.open" &&
            request.sessionId === "local-000",
        ) &&
      host.querySelector("#earlier-current-thread"),
  );
  const opened = runner.requests
    .slice(prior)
    .find(
      (request) =>
        request.type === "session.open" && request.sessionId === "local-000",
    );
  if (
    opened?.type !== "session.open" ||
    opened.historySource !== "corax" ||
    host.querySelectorAll(".thread-item").length !== 5
  )
    throw Error("lookup_open_scope");
}
