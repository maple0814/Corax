import type { CoraxCommand } from "@corax/protocol";

// Operate the real application and observe its WebSocket commands. Only the
// fixed debug adapter can supply these two independent imported threads.
export async function verifyThreadModel({
  wait,
  edit,
  requests,
  model,
  delayed,
  frame,
}: {
  wait: (key: string, predicate: () => unknown) => Promise<void>;
  edit: (draft: string) => Promise<void>;
  requests: CoraxCommand[];
  model: () => string;
  delayed: () => (() => void) | undefined;
  frame: () => Promise<void>;
}) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("thread_model_scope");
  const one = (selector: string) =>
    document.querySelector<HTMLButtonElement>(selector);
  const picker = () => one(".model-picker-button:enabled");
  const sends = () => requests.filter((c) => c.type === "turn.send");
  const high = () =>
    model().includes("下次发送时使用") && model().includes("high");
  const follow = () =>
    !model().includes("fixture") && !model().includes("medium");
  const a = () =>
    model().includes("fixture-main") &&
    model().includes("medium") &&
    model().includes("当前对话模型");
  const other = () => one(".thread-item:enabled");
  const send = async (text: string) => {
    await edit(text);
    await wait("model_submit", () => one(".send-button:enabled"));
    one(".send-button:enabled")!.click();
  };
  await wait("first_thread_model", () => a() && picker());
  picker()!.click();
  const option = () => one('.model-picker-option[title="fixture"]');
  await wait("model_catalog", option);
  if (option()!.getAttribute("aria-pressed") !== "false")
    throw new Error("default_not_bound");
  option()!.click();
  await wait("model_draft", high);
  const text = () => document.querySelector("textarea")?.value;
  const note = "未发：核对第一组";
  const otherNote = "未发：核对第二组";
  await edit(note);
  one(".native-history:not(.main-agent) > button:enabled")!.click();
  await wait("model_other_record", () =>
    one(".native-record:enabled")?.textContent?.includes("第二组模型核对"),
  );
  one(".native-record:enabled")!.click();
  await wait(
    "model_unbound",
    () => other() && follow() && one("textarea:enabled"),
  );
  if (text()) throw new Error("import_inherited_note");
  const title = () => one(".workspace-breadcrumb strong")?.title;
  const firstName = "外部已改名 · 对话 1";
  const secondName = "第二组模型核对 · 对话 2";
  if (title() !== secondName) throw new Error("second_import_title");
  // The unbound label can render before the model hook asks for this group's
  // snapshot. Count requests from the search only after that fetch starts.
  const opened = requests.filter((c) => c.type === "session.open").at(-1);
  if (!opened || opened.sessionId === sends()[0].sessionId)
    throw new Error("filter_selection");
  await wait("filter_snapshot", () =>
    requests.some(
      (c) => c.type === "session.status" && c.sessionId === opened.sessionId,
    ),
  );
  const beforeFilter = requests.length;
  const filter = document.querySelector<HTMLInputElement>(".history-filter")!;
  const search = (value: string) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(filter, value);
    filter.dispatchEvent(new Event("input", { bubbles: true }));
  };
  search("外部已改名");
  await wait(
    "import_filter",
    () =>
      document.querySelectorAll(".thread-item").length === 1 &&
      one(".thread-item:enabled strong")?.textContent === firstName,
  );
  search("");
  await wait(
    "import_clear",
    () => document.querySelectorAll(".thread-item").length === 2,
  );
  if (requests.length !== beforeFilter) throw new Error("filter_dispatch");
  if (title() !== secondName) throw new Error("filter_title");
  picker()!.click();
  await wait("second_model_catalog", option);
  option()!.click();
  await wait("second_default_effort", high);
  picker()!.click();
  const low = () => one(".model-effort-options button:enabled");
  await wait("second_low_option", () => low()?.textContent?.includes("low"));
  low()!.click();
  await wait(
    "second_low_selected",
    () => model().includes("下次发送时使用") && model().includes("low"),
  );
  await send("CORAX_MODEL_FOLLOW");
  await wait(
    "other_thread_low",
    () =>
      picker() && model().includes("当前对话模型") && model().includes("low"),
  );
  picker()!.click();
  const efforts = () => [
    ...document.querySelectorAll<HTMLButtonElement>(
      ".model-effort-options button",
    ),
  ];
  await wait("model_efforts", () => efforts().length === 2);
  if (
    efforts()[0].getAttribute("aria-pressed") !== "true" ||
    !efforts()[1].textContent?.includes("high")
  )
    throw new Error("model_effort_mismatch");
  efforts()[1].click();
  await wait("other_model_choice", high);
  await send("CORAX_MODEL_SELECT");
  await wait("model_held", () => delayed() && other() && picker());
  await edit(otherNote);
  other()!.click();
  await wait("model_return", () => a() && other());
  if (
    title() !== firstName ||
    one(".thread-item:enabled strong")?.textContent !== secondName
  )
    throw new Error("import_name_changed");
  if (text() !== note) throw new Error("original_note_missing");
  delayed()!();
  await frame();
  if (!a()) throw new Error("late_model_crossover");
  other()!.click();
  await wait(
    "other_model_return",
    () =>
      picker() && model().includes("当前对话模型") && model().includes("high"),
  );
  const turns = sends();
  if (
    title() !== secondName ||
    text() !== otherNote ||
    turns.some((c) => c.text.includes("未发：")) ||
    turns.length !== 8 ||
    turns.some((c) => c.historySource !== "corax") ||
    turns
      .slice(0, 6)
      .some((c) =>
        c.main === "codex"
          ? c.selection?.id !== "fixture-main" ||
            c.selection.effort !== "medium"
          : !c.main?.startsWith("remote:") || !!c.selection,
      ) ||
    turns[6].selection?.id !== "fixture" ||
    turns[6].selection.effort !== "low" ||
    turns[6].sessionId === turns[0].sessionId ||
    turns[7].sessionId !== turns[6].sessionId ||
    turns[7].selection?.id !== "fixture" ||
    turns[7].selection.effort !== "high" ||
    requests.some((c) => c.type === "session.create") ||
    document.querySelectorAll(".thread-item").length !== 2
  )
    throw new Error("model_send_scope");
}
