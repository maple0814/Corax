import { isImplementation, type Implementation } from "@corax/protocol";
import type { observeDelegation } from "./delegation-window.js";
import { chooseDropdown, dropdownOptions } from "./dropdown-window.js";

type Wait = (name: string, predicate: () => unknown) => Promise<void>;
const one = (selector: string) =>
  document.querySelector<HTMLButtonElement>(selector);
const action = (label: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      ".implementation-panel button:enabled",
    ),
  ].find((b) => b.textContent === label);
const pressed = (label: string) =>
  action(label)?.getAttribute("aria-pressed") === "true";
const output = () => one(".implementation-panel pre[role=status]")?.textContent;
const version = () => one(".diagram-version:enabled");
const close = async (wait: Wait) => {
  one(".activity-drawer-close")!.click();
  await wait("close_panel", () => !one(".activity-drawer.is-open"));
};
function fill(selector: string, value: string) {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    selector,
  )!;
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    "value",
  )!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
async function revise(
  { events, commands, replay }: ReturnType<typeof observeDelegation>,
  wait: Wait,
  stage: (name: string) => Promise<void>,
) {
  await close(wait);
  const text = "请仅修改 guard.js，只有未见过且原子认领成功的回调才能入账。";
  fill("textarea:enabled", text);
  const send = () => one(".send-button[type=submit]:enabled");
  await wait("revision_entry", send);
  one(".permission-control .composer-mode")!.click();
  const askMode = () =>
    one('.permission-choices button[data-mode="approval-required"]:enabled');
  await wait("revision_ask_mode", askMode);
  askMode()!.click();
  await wait("revision_permission", () =>
    one('.composer-mode[data-permission="approval-required"]'),
  );
  send()!.click();
  const allow = () =>
    one(".approval-card.is-pending .approval-action-allow:enabled");
  await wait("revision_approval", () => events.length >= 5 && allow());
  const cmd = commands.find((c) => c.type === "turn.send"),
    ask = events[4];
  if (
    events.length !== 5 ||
    ask.type !== "approval.requested" ||
    ask.payload.kind !== "file_change" ||
    ask.payload.canAccept !== true ||
    allow()!.closest(".approval-card")?.getAttribute("data-approval-id") !==
      ask.payload.approvalId ||
    cmd?.text !== text ||
    cmd.sessionId !== replay[0].sessionId ||
    cmd.historySource !== "corax" ||
    cmd.selection?.id !== "fixture" ||
    cmd.handoff ||
    cmd.executor ||
    cmd.secondExecutor ||
    commands.some((c) =>
      ["agent.handoff", "plan.review", "run.start", "session.create"].includes(
        c.type,
      ),
    )
  )
    throw Error("revision_scope");
  await stage("approval");
  allow()!.click();
  await wait(
    "revision_accepted",
    () => events[5]?.type === "approval.resolved",
  );
  if (
    events[5].payload.decision !== "accept" ||
    events[5].payload.approvalId !== ask.payload.approvalId
  )
    throw Error("wrong_approval");
  await stage("sources");
  await wait("revision_end", () => events[7]?.type === "turn.completed");
  if (!one(".activity-drawer.is-open")) one(".panel-toggle")!.click();
  const implementation = () =>
    one('.surface-options button[data-panel="implementation"]');
  await wait("revision_panel", implementation);
  implementation()!.click();
  await wait("revision_generate", () => action("总结最近一次运行"));
  fill(".implementation-panel > label input", "guard.js,notify.js");
  await wait(
    "revision_files",
    () =>
      document.querySelector<HTMLInputElement>(
        ".implementation-panel > label input",
      )?.value === "guard.js,notify.js",
  );
  action("总结最近一次运行")!.click();
  await wait("revision_snapshot", () => events[8]?.type === "diagram.created");
}
async function exportPairVersion(
  report: Implementation,
  commands: ReturnType<typeof observeDelegation>["commands"],
  names: Set<string>,
  wait: Wait,
) {
  for (const [view, label] of [
    ["sequence", "UML 时序图"],
    ["flow", "业务流程图"],
  ] as const) {
    action(label)!.click();
    await wait(
      "export_view",
      () => version()?.value === report.id && pressed(label),
    );
    for (const format of ["mmd", "svg"] as const) {
      const title = format === "mmd" ? "Mermaid" : "SVG";
      const save = () => action("脱敏导出 · " + title);
      await wait("export_enabled", save);
      save()!.click();
      const receipt = () =>
        [
          ...document.querySelectorAll(
            ".implementation-panel small[role=status]",
          ),
        ]
          .find((el) =>
            el.textContent?.startsWith(label + " · " + title + " · "),
          )
          ?.textContent?.split(" · ")
          .at(-1);
      await wait("export_receipt", () => save() && receipt());
      const name = receipt()!,
        cmd = commands.filter((c) => c.type === "diagram.export").at(-1);
      if (
        cmd?.id !== report.id ||
        cmd.sessionId !== report.sessionId ||
        cmd.view !== view ||
        cmd.format !== format ||
        !/^report-[a-f0-9-]{36}\.(mmd|svg)$/.test(name) ||
        !name.endsWith("." + format) ||
        names.has(name)
      )
        throw Error("export_identity");
      names.add(name);
      location.hash = "export:" + name;
      await wait(
        "export_confirm",
        () => location.hash === "#ack-export-" + names.size,
      );
    }
  }
}
async function backup(wait: Wait) {
  await close(wait);
  one(".sidebar-settings-button")!.click();
  const link = () => one('.settings-section-link[href="#history"]');
  await wait("settings", link);
  link()!.click();
  await wait("backup_action", () => one("#history button:enabled"));
  one("#history button:enabled")!.click();
  await wait("backup_receipt", () =>
    /^backup-[a-f0-9-]{36}\.sqlite$/.test(
      one("#history [role=status]")?.textContent ?? "",
    ),
  );
}
export async function verifyPairedRecovery(
  probe: ReturnType<typeof observeDelegation>,
  restored: boolean,
  wait: Wait,
  stage: (name: string) => Promise<void>,
  retry: boolean,
) {
  const { commands, events, replay, expectedErrors } = probe;
  if (!restored) await revise(probe, wait, stage);
  const offset = retry ? 4 : 0;
  const first = replay[21 + offset].payload,
    second = (restored ? replay[36 + offset] : events[8]).payload;
  if (
    !isImplementation(first) ||
    !isImplementation(second) ||
    first.source !== "workflow" ||
    second.source !== "native" ||
    second.basis !== "pair-edit" ||
    second.tests !== "unknown" ||
    second.changes !== 1 ||
    second.files.find((f) => f.path === "guard.js")?.evidence !== 35 + offset ||
    second.files.find((f) => f.path === "notify.js")?.evidence !== null
  )
    throw Error("revision_basis");
  await wait("version_options", () => version()?.dataset.optionCount === "2");
  const options = dropdownOptions(version());
  if (
    options.length !== 2 ||
    options[0].value !== first.id ||
    !options[0].textContent?.startsWith("编排运行 · ") ||
    options[1].value !== second.id ||
    !options[1].textContent?.startsWith("原生轮次 · ")
  )
    throw Error("version_labels");
  async function select(id: string, basis: string, node: number) {
    if (version()?.value !== id) chooseDropdown(version(), id);
    const row = () =>
      document.querySelectorAll<HTMLButtonElement>(".diagram-list button")[
        node
      ];
    await wait(
      "switch_version",
      () =>
        one(".implementation-panel > strong")?.textContent?.includes(basis) &&
        row(),
    );
    row().click();
    await wait(
      "choose_node",
      () =>
        row().getAttribute("aria-pressed") === "true" && action("查看此行源码"),
    );
  }
  const node = second.actions.findIndex(
    (a) =>
      a.line === 3 &&
      a.kind === "condition" &&
      second.files[a.file].path === "guard.js",
  );
  if (node < 0) throw Error("missing_condition");
  await select(second.id, second.basis, node);
  for (const view of ["UML 时序图", "业务流程图"]) {
    action(view)!.click();
    const sequence = view === "UML 时序图";
    await wait(sequence ? "revision_uml" : "revision_flow", () => {
      const pane = document.querySelector(
        '.diagram-scroll[aria-label="' + view + '"]',
      );
      return (
        pressed(view) &&
        pane &&
        (sequence
          ? pane.querySelector("svg g.selected path[marker-end]") &&
            !pane.querySelector("rect")
          : pane.querySelector('svg g.selected rect[rx="17"]') &&
            pane.querySelectorAll("rect").length === second.actions.length)
      );
    });
  }
  if (!one(".implementation-panel")?.textContent?.includes("未关联测试回执"))
    throw Error("false_coverage");
  action("查看此行源码")!.click();
  await wait(
    "current_source",
    () =>
      output()?.includes("if (!claimed) return false;") && action("认可此节点"),
  );
  if (!restored) {
    if (pressed("认可此节点") || pressed("指出遗漏"))
      throw Error("opinion_leak");
    action("认可此节点")!.click();
    await wait(
      "review_revision",
      () => events[9]?.type === "diagram.reviewed" && pressed("认可此节点"),
    );
  }
  if (!pressed("认可此节点") || pressed("指出遗漏"))
    throw Error("revision_opinion");
  const comparison = document.querySelector<HTMLDetailsElement>(
    '[data-reading^="compare:"]',
  )!;
  if (!comparison.open) comparison.querySelector("summary")!.click();
  await wait(
    "version_compare",
    () => comparison.open && comparison.querySelector("pre"),
  );
  const changes = comparison.querySelector("pre")!.textContent ?? "";
  const origins = [
    ...comparison.querySelectorAll(".diagram-origins small"),
  ].map((n) => n.textContent);
  if (
    origins.length !== 2 ||
    origins[0] !== `− 编排运行 · ${first.basis}` ||
    origins[1] !== `+ 原生轮次 · ${second.basis}` ||
    !changes.includes("guard.js:3") ||
    changes.includes("notify.js")
  )
    throw Error("node_comparison");
  action("与上一版比较文件源码")!.click();
  await wait("no_old_cache", () => output()?.includes("未能取得两版源码"));
  await select(
    first.id,
    first.basis,
    first.actions.findIndex(
      (a) => a.from === "shouldCredit" && a.kind === "return",
    ),
  );
  if (!pressed("指出遗漏") || pressed("认可此节点")) throw Error("old_opinion");
  const exported = new Set<string>();
  if (!restored) await exportPairVersion(first, commands, exported, wait);
  action("查看此行源码")!.click();
  await wait("stale_source", () => output()?.includes("文件版本已变化"));
  if (
    expectedErrors.join() !== "diff_unavailable,evidence_stale" ||
    output()?.includes("claimed")
  )
    throw Error("source_scope");
  await select(second.id, second.basis, node);
  if (!pressed("认可此节点") || pressed("指出遗漏"))
    throw Error("opinion_changed");
  if (restored) {
    await close(wait);
    one(".model-picker-button:enabled")!.click();
    await wait("isolated_models", () =>
      one('.model-picker-option[title="fixture"]'),
    );
    if (one('.model-picker-option[title^="remote:"]'))
      throw Error("restored_settings");
  } else {
    await exportPairVersion(second, commands, exported, wait);
    await backup(wait);
  }
  const count = (type: string) =>
    commands.filter((c) => c.type === type).length;
  if (
    count("diagram.export") !== (restored ? 0 : 8) ||
    events.length !== (restored ? 0 : 10) ||
    events.some(
      (e) =>
        e.sessionId !== first.sessionId || e.threadId !== replay[0].threadId,
    ) ||
    document.querySelectorAll(".thread-item").length !== 1 ||
    ["run.start", "plan.review", "agent.handoff", "session.create"].some(
      count,
    ) ||
    ["history.backup", "diagram.generate", "diagram.review", "turn.send"].some(
      (t) => count(t) !== Number(!restored),
    ) ||
    probe.failure()
  )
    throw Error("recovery_dispatch");
}
