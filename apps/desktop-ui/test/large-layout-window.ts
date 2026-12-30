// Vite dev fixture, called after the synthetic three-turn window has reopened.
type WindowChecks = {
  stage: (name: string) => Promise<void>;
  wait: (name: string, test: () => unknown, ms?: number) => Promise<void>;
  keydown: (target: HTMLElement, key: string, mode?: string) => KeyboardEvent;
};

const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector);
const root = document.documentElement;

function reachable(control: HTMLElement | null): control is HTMLElement {
  return controlFailure(control) === undefined;
}

function controlFailure(el: HTMLElement | null) {
  if (!el) return "absent";
  if (el.matches(":disabled") || el.closest("[inert]")) return "inactive";
  const r = el.getBoundingClientRect();
  if (r.right > innerWidth + 0.5) {
    const drawer = el.closest(".activity-drawer-body");
    const transform = drawer ? getComputedStyle(drawer).transform : "none";
    if (
      transform !== "none" &&
      r.right - new DOMMatrix(transform).m41 <= innerWidth + 0.5
    )
      return "entry_offset";
    return "right_edge";
  }
  if (r.left < -0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5)
    return "bounds";
  if (r.width < 1 || r.height < 1) return "collapsed";
  if (find(".corax-shell.macos") && r.left < 88 && r.top < 32) return "traffic";
  if (
    !el.contains(
      document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
    )
  )
    return "covered";
}

function edit(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    field instanceof HTMLInputElement
      ? HTMLInputElement.prototype
      : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

export async function verifyLargeLayout({
  stage,
  wait,
  keydown,
}: WindowChecks) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("layout_scope");
  const draft = "回调不可重复记账 / callback idempotency\n".repeat(40);
  const composer = () =>
    document.querySelector<HTMLTextAreaElement>(
      ".composer-surface textarea:enabled",
    );
  const control = async (name: string, selector: string) => {
    let failure: ReturnType<typeof controlFailure>;
    try {
      await wait(
        "layout_" + name,
        () => {
          failure = controlFailure(find(selector));
          return failure === undefined;
        },
        2400,
      );
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== "timeout_layout_" + name
      )
        throw error;
      throw new Error(`${error.message}_${failure}`, { cause: error });
    }
    return find(selector)!;
  };
  const click = async (name: string, selector: string) => {
    const button = await control(name, selector);
    button.focus();
    button.click();
  };
  const openSettings = async () => {
    if (find("#thread-navigation[inert]"))
      await click("navigation", ".mobile-nav-button");
    await click("settings", ".sidebar-settings-button");
    await control("settings_back", "dialog[open] .settings-back-button");
  };
  const appearance = async (dark: boolean) => {
    await openSettings();
    await click(
      "language",
      `#general .language-option:${dark ? "last" : "first"}-child`,
    );
    await wait(
      "layout_language",
      () => root.lang === (dark ? "en-US" : "zh-CN"),
    );
    await click("appearance", 'a[href="#appearance"]');
    const theme = dark ? "dark" : "light";
    const button = `.theme-option:has(.preview-${theme})`;
    await click("theme", button);
    await wait(
      "layout_theme",
      () =>
        root.dataset.theme === theme &&
        find(button)?.getAttribute("aria-pressed") === "true",
    );
    for (const name of ["interfaceSize", "inputSize"]) {
      const slider = document.querySelector<HTMLInputElement>(
        `#pref-${name} input[type="range"]`,
      );
      if (!slider || slider.max !== "20") throw new Error("layout_range");
      const thumb = slider.closest<HTMLElement>(".ui-thumb");
      if (!thumb) throw new Error("layout_thumb");
      thumb.scrollIntoView({ block: "center" });
      await control("slider", `#pref-${name} .ui-thumb`);
      slider.focus();
      if (document.activeElement !== slider)
        throw new Error("layout_slider_focus");
      keydown(slider, "End");
      await wait("layout_maximum", () => slider.value === slider.max);
    }
    await wait(
      "layout_sizes",
      () =>
        getComputedStyle(root).fontSize === "20px" &&
        getComputedStyle(composer()!).fontSize === "20px",
    );
    await click("leave_appearance", ".settings-back-button");
    await wait("layout_closed", () => !find("dialog[open]"));
  };

  if (find(".activity-drawer.is-open"))
    await click("initial_close", ".activity-drawer-close");
  edit(composer()!, draft);
  for (const dark of [false, true]) {
    await appearance(dark);
    for (const width of [320, 768, 1440]) {
      await stage("width" + width);
      await wait(
        "layout_resize",
        () =>
          innerWidth === width &&
          (width > 899 || find("#thread-navigation[inert]")),
      );
      await checkWidth();
    }
  }

  async function checkWidth() {
    const field = await control(
      "composer",
      ".composer-surface textarea:enabled",
    );
    for (const [name, selector] of [
      ["model", ".model-picker-button"],
      ["send", ".send-button"],
      ["permissions", ".permission-control .composer-mode"],
    ] as const)
      await control(name, selector);
    if (
      root.scrollWidth > innerWidth + 1 ||
      composer()?.value !== draft ||
      composer()?.form?.querySelector(".plan-trigger") ||
      getComputedStyle(field).fontSize !== "20px" ||
      getComputedStyle(root).fontSize !== "20px"
    )
      throw new Error("layout_draft_or_width");
    field.focus();
    keydown(field, "Enter", "composing");
    await click("panel", ".panel-toggle");
    await click("open_picker", ".desk-picker");
    const selected = await control(
      "initial_panel",
      '.surface-options [data-panel][aria-pressed="true"]',
    );
    if (selected.dataset.panel !== find(".desk-panel-intro")?.dataset.panel)
      throw Error("layout_panel_mismatch");
    for (const id of [
      "agents",
      "plans",
      "context",
      "workflow",
      "trajectory",
      "implementation",
      "evidence",
      "activity",
    ]) {
      const selector = `.surface-options button[data-panel="${id}"]`;
      if (id !== "agents") await click("picker_" + id, ".desk-picker");
      const label = await control(id + "_label", selector + " .surface-label");
      const overflow =
        find(".surface-options")!.scrollWidth >
        find(".surface-options")!.clientWidth + 1;
      await click(id, selector);
      await control(id + "_closed", '.desk-picker[aria-expanded="false"]');
      if (!find(selector + '[aria-pressed="true"]'))
        throw Error("picker_selection");
      await control(id + "_intro", `.desk-panel-intro[data-panel="${id}"]`);
      if (
        overflow ||
        getComputedStyle(label).display === "none" ||
        !find(`.desk-panel-intro[data-panel="${id}"] h2`)?.textContent ||
        !find(`.desk-panel-intro[data-panel="${id}"] p`)?.textContent ||
        composer()?.value !== draft
      )
        throw new Error("layout_panel_overflow_or_draft");
    }
    if (innerWidth === 1440) {
      const drawer = find(".activity-drawer")!;
      const divider = await control("divider", ".monitor-resize");
      const start = drawer.offsetWidth;
      divider.focus();
      keydown(divider, "ArrowLeft");
      await wait("layout_panel_wider", () => drawer.offsetWidth > start);
      keydown(divider, "End");
      await wait(
        "layout_panel_limit",
        () =>
          drawer.offsetWidth === Number(divider.getAttribute("aria-valuemax")),
      );
      if (find(".work-column")!.clientWidth < 460 || !reachable(composer()))
        throw new Error("layout_panel_crowded");
      divider.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      await wait("layout_panel_reset", () => drawer.offsetWidth === start);
    }
    await click("panel_close", ".activity-drawer-close");
    await wait("layout_panel_closed", () => !find(".activity-drawer.is-open"));
    await wait(
      "layout_panel_focus",
      () => document.activeElement === find(".panel-toggle"),
    );
    await openSettings();
    if (innerWidth < 768) {
      for (const escape of [true, false]) {
        await click("compact", ".search-compact");
        const input = await control("search", ".settings-search input");
        await wait(
          "layout_search_focus",
          () => document.activeElement === input,
        );
        if (escape) keydown(input, "Escape");
        else await click("search_close", ".settings-search button");
        await wait(
          "layout_search_return",
          () =>
            document.activeElement === find(".search-compact") &&
            reachable(find(".search-compact")),
        );
      }
    }
    await click("exit", ".settings-back-button");
    await wait(
      "layout_return",
      () =>
        !find("dialog[open]") &&
        reachable(composer()) &&
        composer()?.value === draft,
    );
    if (innerWidth <= 899) {
      await click("open_navigation", ".mobile-nav-button");
      const brand = await control("nav_back", ".sidebar-brand");
      const search = (await control(
        "thread_search",
        ".thread-filter input",
      )) as HTMLInputElement;
      search.focus();
      edit(search, "unmatched-filter-query");
      await control("clear_filter", ".clear-thread-filter");
      keydown(search, "Escape");
      await wait(
        "layout_filter_cleared",
        () =>
          search.value === "" &&
          document.activeElement === search &&
          reachable(brand),
      );
      brand.focus();
      keydown(brand, "Escape");
      await wait("layout_nav_hidden", () => find("#thread-navigation[inert]"));
      await wait(
        "layout_nav_focus",
        () => document.activeElement === find(".mobile-nav-button"),
      );
      await wait("layout_nav_composer", () => reachable(composer()));
    }
  }
}
