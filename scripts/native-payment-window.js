// Embedded only in a debug WebView with the registered F2 fixture. All active
// decisions come from the current card. Only a closed decline is probed twice.
window.__coraxNativePayment = async (ui) => {
  const scenario = window.__coraxPaymentAction;
  const actions = {
    "native-payment": ["accept"],
    "native-report": ["accept"],
    "native-decline": ["decline"],
    "native-cancel": ["cancel"],
    "native-expiry": ["expire"],
    "native-followup": ["accept", "decline", "cancel", "expire"],
  }[scenario];
  ui.check(actions, "unknown_payment_action");
  for (const [index, action] of actions.entries()) {
    await ui.wait(() => ui.select("textarea:enabled"));
    const offset = ui.events.length;
    await paymentTurn({
      ...ui,
      action,
      index,
      events: () => ui.events.slice(offset),
    });
    const requests = ui.ofType("approval.requested");
    const resolved = ui.ofType("approval.resolved");
    ui.check(
      requests.length === index + 1 &&
        resolved.length === requests.length &&
        new Set(requests.map((e) => e.turnId)).size === requests.length &&
        new Set(requests.map((e) => e.approvalId)).size === requests.length &&
        !ui.select(".approval-card.is-pending"),
      "f2_reused_request",
    );
    if (index && action === "decline")
      await ui.checkClosedDecline(resolved[index]);
    if (action === "accept" && actions.length > 1) {
      ui.select(".activity-drawer-close").click();
      await ui.wait(() => !ui.select(".activity-drawer.is-open"));
    }
  }
  if (scenario === "native-report") await window.__coraxNativeReport(ui);
};

async function paymentTurn({
  send,
  wait,
  stage,
  select,
  all,
  events,
  action,
  index,
  ofType: allOfType,
  check,
  mark,
}) {
  const ofType = (type) => events().filter((event) => event.type === type);
  const change = index
    ? `New request ${index}: use apply_patch once on the existing service.mjs to insert the single comment line // review-${index} just above the line export async function settle(id) {. Leave the duplicate guard intact. `
    : "Use apply_patch once on the existing service.mjs: replace the blank line immediately after `export async function settle(id) {` with exactly `  if (seen(id)) return 'duplicate';` (two spaces). ";
  mark("f2_send");
  await send(
    change +
      "Do not change anything else. If refused, cancelled or expired, stop and do not retry. " +
      (action === "accept"
        ? "After the change run exactly `node --test payment.test.mjs` and then `git diff -- service.mjs` as two separate commands. Run no other commands. Stop after the diff."
        : "Do not run any commands. Stop after this one attempt."),
  );
  mark("f2_request");
  await wait(() => ofType("approval.requested").length, 55000);
  const [request] = ofType("approval.requested");
  const [start] = ofType("turn.started");
  const first = allOfType("turn.started")[0];
  const bound = (event, ...keys) =>
    ["sessionId", "threadId", "turnId", ...keys].every(
      (key) => request[key] && event?.[key] === request[key],
    );
  const fileEvents = () =>
    ofType("activity.updated").filter((e) => e.activityKind === "file");
  const target = (e) =>
    bound(e, "itemId") &&
    e.activityChanges?.length === 1 &&
    e.activityChanges[0].operation === "update" &&
    e.activityChanges[0].path === "service.mjs";
  check(
    bound(start) &&
      first.sessionId === request.sessionId &&
      first.threadId === request.threadId &&
      start.seq < request.seq &&
      request.kind === "file_change" &&
      request.status === "requested" &&
      request.approvalId &&
      request.canAccept &&
      request.availableDecisions?.includes(
        action === "expire" ? "decline" : action,
      ),
    "f2_bad_request",
  );
  const [opening] = fileEvents();
  check(
    fileEvents().length === 1 &&
      target(opening) &&
      opening.activityStatus === "running" &&
      opening.seq < request.seq,
    "f2_unverified_file",
  );
  const card = () =>
    all(".approval-card").find(
      (row) =>
        row.dataset.approvalId === request.approvalId &&
        row.dataset.turnId === request.turnId,
    );
  mark("f2_card");
  await wait(() => card()?.classList.contains("is-pending"), 3000);
  await stage(index ? `followup_${action}` : "approval");
  check(
    ofType("approval.requested").length === 1 &&
      !ofType("approval.resolved").length,
    "f2_unexpected_approval",
  );
  if (action !== "expire") {
    const button = card()?.querySelector(
      `.approval-action-${action === "accept" ? "allow" : action}:enabled`,
    );
    check(button, "f2_action_unavailable");
    button.click();
  }
  mark("f2_receipt");
  await wait(
    () =>
      ofType("approval.resolved").length &&
      card()?.classList.contains("is-resolved"),
    action === "expire" ? 325000 : 12000,
  );
  const [receipt] = ofType("approval.resolved");
  check(
    bound(receipt, "approvalId", "itemId") &&
      receipt.seq > request.seq &&
      receipt.kind === request.kind &&
      receipt.decision === (action === "expire" ? "decline" : action) &&
      receipt.status ===
        (action === "expire"
          ? "expired"
          : action === "cancel"
            ? "cancelled"
            : "responded"),
    "f2_receipt_mismatch",
  );
  if (action === "expire")
    check(
      Date.parse(request.expiresAt) - Date.parse(request.occurredAt) >=
        299000 &&
        Date.parse(receipt.occurredAt) >= Date.parse(request.expiresAt) &&
        card().textContent.includes("审批已过期"),
      "f2_expiry_mismatch",
    );
  const expected = ["node --test payment.test.mjs", "git diff -- service.mjs"];
  const matches = (text, i) =>
    text === expected[i] ||
    (i === 1 &&
      ["-lc", "-c"].some((flag) => text === `[PATH] ${flag} '${expected[i]}'`));
  // Only refine the observation point. Keep one deadline and all terminal checks.
  const checkpoint = () => {
    if (action !== "accept") return "f2_terminal";
    const [, file] = fileEvents();
    if (!file) return "f2_file_result";
    if (
      !target(file) ||
      file.activityStatus !== "completed" ||
      file.seq <= receipt.seq
    )
      return "f2_file_mismatch";
    const seen = ofType("activity.updated").filter(
      (e) => e.activityKind === "command",
    );
    let seq = file.seq;
    for (const [i, name] of ["test", "diff"].entries()) {
      const [begin, done] = seen.slice(i * 2, i * 2 + 2);
      if (!begin) return `f2_${name}_start`;
      if (
        !bound(begin) ||
        !begin.itemId ||
        begin.seq <= seq ||
        !matches(begin.activityCommand, i) ||
        begin.activityStatus !== "running"
      )
        return `f2_${name}_mismatch`;
      if (!done) return `f2_${name}_result`;
      if (
        !bound(done) ||
        done.itemId !== begin.itemId ||
        done.seq <= begin.seq ||
        !matches(done.activityCommand, i) ||
        done.activityStatus !== "completed" ||
        done.activityExitCode !== 0
      )
        return `f2_${name}_mismatch`;
      seq = done.seq;
    }
    return seen.length === 4 ? "f2_terminal" : "f2_extra_command";
  };
  const terminal = () =>
    events().filter((e) =>
      ["turn.completed", "turn.interrupted", "turn.failed"].includes(e.type),
    );
  await wait(() => {
    mark(checkpoint());
    return terminal().length || ofType("approval.requested").length > 1;
  }, 50000);
  const [end] = terminal();
  check(
    ofType("approval.requested").length === 1 &&
      ofType("approval.resolved").length === 1 &&
      ofType("turn.started").length === 1 &&
      terminal().length === 1 &&
      bound(end) &&
      receipt.seq < end.seq &&
      end.type ===
        (action === "cancel" ? "turn.interrupted" : "turn.completed") &&
      !events().some((e) => /^(plan|run|workflow)\./.test(e.type)),
    "f2_terminal_mismatch",
  );
  const commands = ofType("activity.updated").filter(
    (e) => e.activityKind === "command",
  );
  if (action !== "accept") {
    check(
      !commands.length &&
        fileEvents().every(
          (e) => target(e) && e.activityStatus !== "completed",
        ),
      "f2_unexpected_write",
    );
    return;
  }
  const [, file] = fileEvents();
  check(
    fileEvents().length === 2 &&
      target(file) &&
      file.activityStatus === "completed" &&
      receipt.seq < file.seq,
    "f2_missing_file_result",
  );
  check(commands.length === 4, "f2_command_count");
  const outputs = expected.map((_, i) => {
    const [begin, done] = commands.slice(i * 2, i * 2 + 2);
    // The test must have been recognized before redaction. For Diff the
    // outer fixture independently runs Git against the retained V1 tree.
    check(
      bound(begin) &&
        bound(done) &&
        begin.itemId &&
        begin.itemId === done.itemId &&
        matches(begin.activityCommand, i) &&
        matches(done.activityCommand, i) &&
        begin.activityStatus === "running" &&
        done.activityStatus === "completed" &&
        done.activityExitCode === 0 &&
        (i ? commands[1].seq : file.seq) < begin.seq &&
        begin.seq < done.seq &&
        done.seq < end.seq,
      `f2_command_${i}`,
    );
    return ofType("activity.updated")
      .filter(
        (event) =>
          event.activityKind === "output" &&
          bound(event) &&
          event.itemId === begin.itemId,
      )
      .map((event) => event.activityDelta)
      .join("");
  });
  check(
    ["signature", "first", "duplicate"].every((name) =>
      outputs[0].includes(name),
    ) &&
      /(?:#|ℹ) pass 3\b/.test(outputs[0]) &&
      /(?:#|ℹ) fail 0\b/.test(outputs[0]),
    "f2_test_output",
  );
  check(
    outputs[1].includes("diff --git a/service.mjs b/service.mjs") &&
      outputs[1].includes("+  if (seen(id)) return 'duplicate';"),
    "f2_diff_output",
  );
  mark("f2_activity");
  select(".activity-drawer-toggle").click();
  const rows = () =>
    all('.activity-drawer.is-open .execution-preview[data-kind="command"]');
  await wait(() => rows().length === 2);
  for (const row of rows())
    if (!row.hasAttribute("open")) row.querySelector("summary").click();
  mark("f2_previews");
  await wait(() =>
    rows().every((row) => row.querySelector(".execution-output")?.offsetWidth),
  );
  for (const [i, command] of expected.entries()) {
    const row = rows().find((entry) =>
      entry.querySelector("pre")?.textContent.includes(command),
    );
    check(
      row?.querySelector("summary").textContent.includes("退出码 0") &&
        row.querySelector(".execution-output").textContent.trim() ===
          outputs[i].trim(),
      `f2_preview_${i}`,
    );
  }
}
