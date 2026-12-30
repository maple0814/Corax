// Desktop smoke only. Read the mounted workbench; no direct Runner access.
type Wait = (name: string, predicate: () => unknown) => Promise<void>;
type Phase = "first" | "second" | "reopened" | "continued";
const one = (selector: string) => document.querySelector<HTMLElement>(selector);
const entries = () => [
  ...document.querySelectorAll<HTMLElement>(".agent-monitor .instance-entry"),
];
const detail = () => one(".instance-detail > .instance-identity")?.textContent;

async function inspectChild(wait: Wait, previous: boolean) {
  const turn = previous ? "old-task" : "new-task";
  const parent = previous ? "project-a a-three" : "project-a-return a-four";
  const input = previous ? 17 : 63;
  const matches = entries().filter(
    (row) =>
      row.querySelector("strong")?.textContent?.endsWith(" · reviewer") &&
      row.querySelector("small")?.textContent?.includes(turn),
  );
  if (matches.length !== 1 || !matches[0].textContent?.includes("已完成"))
    throw Error("project_child_receipt");
  const child = matches[0];
  child.click();
  await wait("project_child_detail", () => {
    const values = [...document.querySelectorAll(".usage-inspector dd")].map(
      (node) => node.textContent,
    );
    return (
      child.getAttribute("aria-pressed") === "true" &&
      detail() === `reviewer ${turn}` &&
      values.join() === [input, 100, previous ? 80 : 180].join() &&
      document.querySelector<HTMLMeterElement>(".usage-inspector meter")
        ?.value === input &&
      !one(".instance-detail .attempt-actions") &&
      one(".instance-parent")
    );
  });
  one(".instance-parent")!.click();
  await wait(
    "project_parent",
    () =>
      detail() === parent &&
      !one(".instance-parent") &&
      entries().filter((x) => x.getAttribute("aria-pressed") === "true")
        .length === 1,
  );
}

export async function verifyProjectMonitor(wait: Wait, phase: Phase) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const toggle = one(".panel-toggle")!;
  if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
  const agents = '.surface-options button[data-panel="agents"]';
  await wait("project_picker", () => one(".desk-picker")?.offsetWidth);
  if (one(".desk-picker")?.getAttribute("aria-expanded") === "false")
    one(".desk-picker")!.click();
  await wait("project_panel_menu", () => one(agents)?.offsetWidth);
  one(agents)!.click();
  await wait("project_filters", () => one(".instance-filters .ui-check"));
  for (const check of document.querySelectorAll<HTMLElement>(
    '.instance-filters .ui-check[aria-checked="true"]',
  )) {
    check.click();
    await wait(
      "project_filter_clear",
      () => check.getAttribute("aria-checked") === "false",
    );
  }
  const count = phase === "second" ? 1 : phase === "continued" ? 6 : 4;
  await wait("project_rows", () => entries().length === count);
  if (!one('.agent-monitor [role="note"]')?.textContent?.includes("未上报"))
    throw Error("project_observation_scope");
  if (phase === "second") {
    entries()[0].click();
    await wait(
      "project_b_only",
      () => detail() === "project-b b-one" && !one(".instance-parent"),
    );
  } else {
    if (phase === "continued") await inspectChild(wait, false);
    await inspectChild(wait, true);
  }
  const filter = one(".instance-filters .ui-check")!;
  filter.click();
  await wait(
    "project_no_live_rows",
    () =>
      filter.getAttribute("aria-checked") === "true" &&
      !entries().length &&
      !one(".instance-detail"),
  );
  filter.click();
  await wait("project_rows_back", () => entries().length === count && detail());
  toggle.click();
  await wait("project_panel_closed", () => !one(".activity-drawer.is-open"));
}
