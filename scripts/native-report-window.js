// Debug-only F2 check. Report creation and source lookup use the desktop controls.
window.__coraxNativeReport = async ({
  select,
  all,
  wait,
  check,
  mark,
  ofType,
}) => {
  const fields = "entry.mjs,service.mjs,store.mjs,notify.mjs";
  const button = (text) =>
    all(".implementation-panel button:enabled").find(
      (b) => b.textContent === text,
    );
  const pressed = (text) =>
    button(text)?.getAttribute("aria-pressed") === "true";
  const input = () => select(".implementation-panel > label input");
  mark("native_report_open");
  select(".activity-drawer-close").click();
  await wait(
    () => !select(".activity-drawer.is-open") && select(".panel-toggle"),
  );
  select(".panel-toggle").click();
  const panel = ".surface-options button[data-panel=implementation]";
  await wait(() => select(panel));
  select(panel).click();
  await wait(input);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
    input(),
    fields,
  );
  input().dispatchEvent(new Event("input", { bubbles: true }));
  mark("native_report_ready");
  await wait(() => input().value === fields && button("总结最近一次运行"));
  check(!ofType("diagram.created").length, "unexpected_auto_report");
  button("总结最近一次运行").click();
  mark("native_report_receipt");
  await wait(() => ofType("diagram.created").length);
  mark("native_report_sequence");
  await wait(() => pressed("UML 时序图") && button("查看此行源码"));
  const [event] = ofType("diagram.created");
  const report = event.report;
  const [start] = ofType("turn.started");
  const [end] = ofType("turn.completed");
  const completed = (kind) =>
    ofType("activity.updated").filter(
      (e) =>
        e.sessionId === start.sessionId &&
        e.threadId === start.threadId &&
        e.turnId === start.turnId &&
        e.activityKind === kind &&
        e.activityStatus === "completed",
    );
  const files = completed("file");
  const commands = completed("command");
  const [file] = files;
  const [test, diff] = commands;
  check(
    files.length === 1 &&
      commands.length === 2 &&
      file.activityChanges?.[0]?.path === "service.mjs" &&
      test.activityCommand === "node --test payment.test.mjs" &&
      file.seq < test.seq &&
      test.seq < diff.seq &&
      diff.seq < end.seq,
    "native_report_activity",
  );
  check(
    event.sessionId === start.sessionId &&
      event.threadId === start.threadId &&
      end.seq < event.seq &&
      report.basis === start.turnId &&
      report.sessionId === start.sessionId &&
      report.source === "native" &&
      report.status === "completed" &&
      report.changes === 1 &&
      report.files.map((f) => f.path).join() === fields &&
      report.files[1].evidence === file.seq &&
      !report.gaps.length &&
      !("coverage" in report) &&
      report.actions.length === 23,
    "native_report_basis",
  );
  const [receipt] = report.tests;
  check(
    report.tests.length === 1 &&
      receipt.path === "payment.test.mjs" &&
      receipt.seq === test.seq &&
      receipt.exitCode === 0 &&
      test.activityExitCode === 0,
    "native_report_receipt",
  );
  mark("native_report_drawing");
  const { verifyPaymentDrawing, verifyPaymentReceipt } =
    await import("/test/payment-drawing-window.ts");
  verifyPaymentReceipt(test.seq, 0);
  verifyPaymentDrawing(report, "sequence");
  mark("native_report_flow");
  button("业务流程图").click();
  await wait(
    () =>
      pressed("业务流程图") && all(".diagram-scroll svg rect").length === 23,
  );
  verifyPaymentDrawing(report, "flow");
  const rows = () => all(".diagram-list button");
  mark("native_report_nodes");
  await wait(() => rows().length === 23);
  check(
    rows()[7].textContent.includes("条件 seen · settle · service.mjs:4") &&
      rows()[8].textContent.includes("返回 settle") &&
      rows()[10].textContent.includes("等待 notify") &&
      rows()[12].textContent.includes("调用 queue"),
    "native_report_routes",
  );
  mark("native_report_source");
  rows()[7].click();
  await wait(
    () =>
      rows()[7]?.getAttribute("aria-pressed") === "true" &&
      button("查看此行源码"),
  );
  button("查看此行源码").click();
  await wait(() =>
    select(".implementation-panel pre[role=status]")?.textContent.includes(
      "if (seen(id)) return 'duplicate';",
    ),
  );
  check(
    ofType("diagram.created").length === 1 &&
      !ofType("diagram.reviewed").length &&
      ofType("turn.started").length === 1 &&
      ofType("approval.requested").length === 1,
    "native_report_extra_dispatch",
  );
};
