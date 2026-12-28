// Exercise the mounted desktop diagram. No direct service calls or test-only UI state.
export async function verifyDiagramKeys(
  wait: (name: string, ready: () => boolean) => Promise<void>,
) {
  const get = <T extends HTMLElement = HTMLElement>(query: string) => {
    const scope = document.querySelector<HTMLElement>("dialog[open]");
    const element = scope
      ? query.startsWith(".diagram-large")
        ? document.querySelector<T>(query)
        : scope.querySelector<T>(query)
      : document.querySelector<T>(".implementation-panel " + query);
    if (!element) throw new Error(`keyboard_control_missing:${query}`);
    return element;
  };
  const search = () =>
    get<HTMLInputElement>(".diagram-canvas input[type=search]");
  const pane = () => get(".diagram-scroll");
  const rows = () => [...get(".diagram-list").querySelectorAll("button")];
  const pressed = () =>
    rows().find((x) => x.getAttribute("aria-pressed") === "true");
  const check = (ok: unknown, reason: string) => {
    if (!ok) throw new Error(reason);
  };
  const key = (
    name: string,
    opts: KeyboardEventInit = {},
    processing = false,
  ) => {
    const event = new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      cancelable: true,
      ...opts,
    });
    if (processing) Object.defineProperty(event, "keyCode", { value: 229 });
    document.activeElement!.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const edit = (input: HTMLInputElement, value: string) => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const action = (name: string) =>
    [
      ...get(".attempt-actions").querySelectorAll("button"),
      ...get(".diagram-canvas").querySelectorAll("button"),
    ].find((b) => b.textContent === name)!;
  const visible = (el: Element, box: Element) => {
    const a = el.getBoundingClientRect(),
      b = box.getBoundingClientRect();
    const x = a.left + a.width / 2,
      y = a.top + a.height / 2;
    return (
      a.width > 0 &&
      a.height > 0 &&
      x > b.left &&
      x < b.right &&
      y > b.top &&
      y < b.bottom
    );
  };
  const located = () => {
    const label = pane().querySelector("g.selected > text");
    if (!label || !label.textContent?.startsWith("#23 · ")) return false;
    const large = document.querySelector("dialog.diagram-large");
    return large ? large.contains(label) : visible(label, pane());
  };
  search().focus();
  edit(search(), "no-such-node");
  await wait("empty_filter", () => rows().length === 0);
  check(
    !key("ArrowDown") && document.activeElement === search(),
    "empty_navigation",
  );
  edit(search(), "queue");
  await wait("queue_matches", () => rows().length === 3);
  for (const blocked of [
    { isComposing: true },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
  ]) {
    check(
      !key("ArrowDown", blocked) && document.activeElement === search(),
      "modified_search",
    );
  }
  check(!key("ArrowDown", {}, true) && !pressed(), "conversion_search");
  check(
    key("ArrowDown") && document.activeElement === rows()[0],
    "search_entry",
  );
  check(key("End") && document.activeElement === rows().at(-1), "end_result");
  check(
    key("ArrowUp") && document.activeElement === rows()[1] && !pressed(),
    "previous_result",
  );
  check(key("Home") && document.activeElement === rows()[0], "home_result");
  check(
    key("ArrowDown") && document.activeElement === rows()[1],
    "next_result",
  );
  check(
    !key("ArrowDown", { isComposing: true }) &&
      !key("End", {}, true) &&
      document.activeElement === rows()[1] &&
      !pressed(),
    "conversion_result",
  );
  search().focus();
  check(
    key("ArrowUp") && document.activeElement === rows().at(-1) && !pressed(),
    "last_result",
  );
  check(
    !key("Enter", { isComposing: true }) && !key(" ", {}, true) && !pressed(),
    "conversion_activate",
  );
  check(key("Home") && key(" "), "space_result");
  await wait(
    "space_located",
    () =>
      pressed() === rows()[0] &&
      !!pane()
        .querySelector("g.selected > text")
        ?.textContent?.startsWith("#13 · "),
  );
  check(
    key("End") &&
      pressed() === rows()[0] &&
      document.activeElement === rows().at(-1),
    "browse_without_activation",
  );
  check(key("Enter"), "activate_result");
  await wait("last_located", located);
  check(
    pressed() === document.activeElement &&
      rows().filter((b) => b.tabIndex === 0).length === 1,
    "tab_stop",
  );
  edit(search(), "");
  await wait("cleared", () => rows().length === 23);
  check(
    pressed() === rows().at(-1) && visible(pressed()!, get(".diagram-list")),
    "result_clipped",
  );
  action("放大查看").click();
  await wait(
    "large_location",
    () => !!document.querySelector("dialog.diagram-large") && located(),
  );
  edit(get<HTMLInputElement>(".diagram-large input[type=range]"), "170");
  await wait(
    "zoom_location",
    () =>
      get(".diagram-large label").textContent!.includes("170%") && located(),
  );
  const p = pane();
  p.focus();
  const { scrollLeft: left, scrollTop: top } = p;
  check(
    left > 0 &&
      top > 0 &&
      !key("ArrowLeft", { altKey: true }) &&
      p.scrollLeft === left,
    "pan_start",
  );
  check(
    key("ArrowLeft") &&
      key("ArrowUp") &&
      p.scrollLeft < left &&
      p.scrollTop < top,
    "pan_back",
  );
  check(
    key("ArrowRight") &&
      key("ArrowDown") &&
      Math.abs(p.scrollLeft - left) < 2 &&
      Math.abs(p.scrollTop - top) < 2,
    "pan_return",
  );
  key("Escape");
  await wait(
    "close_location",
    () => !document.querySelector(".diagram-large") && located(),
  );
  const toggle = action("放大查看");
  if (document.activeElement !== toggle) {
    const active = document.activeElement;
    throw Error(
      "toggle_focus_" +
        (active === document.body
          ? "body"
          : active?.closest(".diagram-basis")
            ? "basis"
            : active?.tagName) +
        (toggle.closest("[inert]") ? "_inert" : ""),
    );
  }
  action("业务流程图").click();
  await wait(
    "flow_location",
    () => !!pane().querySelector("rect") && located(),
  );
  action("UML 时序图").click();
  await wait(
    "sequence_location",
    () => !pane().querySelector("rect") && located(),
  );
}
