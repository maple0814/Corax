// Exercise the debug WebView without touching the system clipboard.
export async function verifyImportedText(
  wait: (name: string, ready: () => unknown) => Promise<void>,
) {
  const one = <T extends HTMLElement = HTMLElement>(selector: string) =>
    document.querySelector<T>(selector);
  const input = (
    element: HTMLInputElement | HTMLTextAreaElement,
    value: string,
  ) => {
    const prototype =
      element instanceof HTMLInputElement
        ? HTMLInputElement.prototype
        : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value,
    );
    element.dispatchEvent(new Event("input", { bubbles: true }));
  };
  one(".toolbar-search")!.click();
  await wait("history_find", () => one(".conversation-search input"));
  const field = one<HTMLInputElement>(".conversation-search input")!;
  input(field, "从 Codex 历史导入");
  await wait("history_origin_not_searchable", () => one(".no-search-results"));
  input(field, "核对重复回调");
  await wait(
    "history_body_match",
    () => one(".message-user .message-origin") && one(".message-body mark"),
  );
  const body = one(".message-user .message-body")!.textContent;
  if (!body?.includes("核对重复回调") || body.includes("从 Codex 历史导入"))
    throw new Error("history_body_label");
  if (!one('.message-user button[aria-label="复制消息"]'))
    throw new Error("user_copy_action_missing");
  one('.message-user button[aria-label="在输入框中编辑"]')!.click();
  const draft = one<HTMLTextAreaElement>(".conversation-pane textarea")!;
  await wait("history_edit_text", () => draft.value === body);
  input(draft, "");
  one(".conversation-search button")!.click();
  await wait(
    "history_close_search",
    () =>
      !draft.value &&
      !one(".conversation-search") &&
      document.querySelectorAll(".message-origin").length === 3,
  );
}
