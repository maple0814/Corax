// Operate the mounted project sidebar; never seed the database or inject rows.
type Wait = (name: string, predicate: () => unknown) => Promise<void>;
const button = (selector: string) =>
  document.querySelector<HTMLButtonElement>(selector);
const activeGroup = () =>
  document.querySelector<HTMLElement>('.project-group[data-active="true"]');
const rows = () => [
  ...(activeGroup()?.querySelectorAll<HTMLButtonElement>(".thread-item") ?? []),
];
const names = () => rows().map((el) => el.querySelector("strong")?.title);
const selected = () =>
  rows().findIndex((el) => el.getAttribute("aria-current") === "page");
const more = () =>
  activeGroup()?.querySelector<HTMLButtonElement>(
    ".history-pagination button:enabled",
  );
const empty = () =>
  !!button(".connection-state.is-ready") &&
  document.querySelector<HTMLTextAreaElement>("textarea:enabled")?.value ===
    "" &&
  !document.querySelector(".message-user, .message-assistant") &&
  !activeGroup()?.querySelector('.thread-item[aria-current="page"]');

export function projectHistory(wait: Wait, readChat: () => string[]) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  async function chooseModel(id: string) {
    const option = `.model-picker-option[title="${id}"]:enabled`;
    await wait("model_button", () => button(".model-picker-button:enabled"));
    button(".model-picker-button")!.click();
    await wait("model_list", () => button(option));
    const title = button(option)!.querySelector("span")?.textContent;
    if (title !== `Codex · ${id}`) throw Error("catalog_label");
    button(option)!.click();
    await wait(
      "model_choice",
      () =>
        !button(option) &&
        button(
          ".model-picker-button > span:not(.agent-mark):not(.effort-label):not(.model-speed-label)",
        )?.textContent === title,
    );
  }
  async function edit(value: string) {
    const field =
      document.querySelector<HTMLTextAreaElement>("textarea:enabled")!;
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "input",
      () =>
        field.value === value && button(".send-button[type=submit]:enabled"),
    );
  }
  async function ask(value: string, response: string, stream = false) {
    await edit(value);
    button(".send-button[type=submit]")!.click();
    await wait(
      "reply",
      () =>
        readChat().at(-1) === response &&
        (stream
          ? button(".stop-button:enabled")
          : button(".connection-state.is-ready") &&
            button(".workspace-picker-button:enabled") &&
            button("textarea:enabled")),
    );
  }
  async function expand() {
    await wait("more_available", more);
    more()!.click();
    await wait(
      "six_rows",
      () =>
        rows().length === 6 &&
        new Set(names()).size === 6 &&
        names().every(Boolean),
    );
  }
  async function populate() {
    const order = names();
    if (order.length !== 1 || !order[0]) throw Error("first_label");
    for (let n = 1; n <= 5; n++) {
      button(".sidebar-new-thread:enabled")!.click();
      await wait("side_blank", empty);
      await ask(`CORAX_SIDE_${n}`, `旁组 ${n}`);
      await wait(
        "side_order",
        () => selected() === 0 && rows().length === Math.min(5, n + 1),
      );
      const newest = names()[0];
      if (!newest || order.includes(newest)) throw Error("side_identity");
      order.unshift(newest);
      if (names().join() !== order.slice(0, 5).join() || (n === 4 && more()))
        throw Error("side_recency");
    }
    await expand();
    if (names().join() !== order.join()) throw Error("side_order");
    rows()[5].click();
    await wait(
      "first_reselected",
      () => selected() === 5 && !!button(".connection-state.is-ready"),
    );
  }
  async function findOldest(lookup: () => Promise<void>) {
    const earlier = () =>
      activeGroup()?.querySelector("#earlier-current-thread");
    const old = button(".workspace-titlebar strong[title]")?.title;
    const five = names();
    if (
      !old ||
      five.includes(old) ||
      rows().length !== 5 ||
      selected() !== -1 ||
      !more() ||
      !earlier()
    )
      throw Error("off_page_selection");
    button(".sidebar-new-thread:enabled")!.click();
    await wait("new_conversation", empty);
    if (names().join() !== five.join() || earlier())
      throw Error("old_still_pinned");
    await expand();
    await wait(
      "page_loaded",
      () =>
        more() &&
        activeGroup()?.querySelectorAll(".history-pagination button").length ===
          1,
    );
    if (names().join() !== [...five, old].join()) throw Error("off_page_order");
    const filter = document.querySelector<HTMLInputElement>(".history-filter")!;
    const number = old?.match(/(\d+)$/u)?.[1];
    if (!number) throw Error("off_page_number");
    filter.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(filter, "#" + number);
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "off_page_match",
      () => rows().length === 1 && names()[0] === old,
    );
    filter.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      }),
    );
    if (document.activeElement !== rows()[0] || selected() !== -1)
      throw Error("off_page_focus");
    button(".clear-thread-filter")!.click();
    await wait("before_lookup", () => rows().length === 6 && selected() === -1);
    await lookup();
    await wait(
      "opened_from_lookup",
      () => selected() === 5 && button(".connection-state.is-ready"),
    );
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(filter, "#" + number);
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(
      "sixth_filtered",
      () =>
        selected() === 0 &&
        names()[0] === old &&
        !!button(".connection-state.is-ready"),
    );
    button(".clear-thread-filter")!.click();
    await wait(
      "sixth_selected",
      () => selected() === 5 && !!button(".connection-state.is-ready"),
    );
    more()!.click();
    await wait(
      "collapsed_selection",
      () =>
        names().join() === five.join() &&
        selected() === -1 &&
        earlier() &&
        button(".workspace-titlebar strong[title]")?.title === old,
    );
  }
  async function returnToLatest() {
    const latest = names()[0];
    const history = JSON.stringify(readChat());
    const model = () =>
      button(
        ".model-picker-button > span:not(.agent-mark):not(.effort-label):not(.model-speed-label)",
      )?.textContent;
    if (!latest || selected() !== 0 || model() !== "Codex · fixture-next")
      throw Error("fourth_model");
    // Release the live carrier before visiting another group. No scratch send.
    button(".sidebar-new-thread:enabled")!.click();
    await wait("after_fourth", empty);
    if (names()[0] !== latest || rows().length !== 5)
      throw Error("closed_order");
    rows()[1].click();
    await wait(
      "side_replay",
      () =>
        selected() === 1 &&
        JSON.stringify(readChat()) ===
          JSON.stringify(["CORAX_SIDE_5", "旁组 5"]) &&
        !!button(".connection-state.is-ready") &&
        model() !== "Codex · fixture-next",
    );
    rows()[0].click();
    await wait(
      "fourth_replay",
      () =>
        selected() === 0 &&
        names()[0] === latest &&
        JSON.stringify(readChat()) === history &&
        !!button(".connection-state.is-ready") &&
        !!button(".model-picker-button:enabled") &&
        model() === "Codex · fixture-next",
    );
  }
  return { populate, findOldest, returnToLatest, chooseModel, ask, edit };
}
