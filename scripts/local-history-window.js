// Debug-only isolated workspace, synthetic agent. No native history or model calls.
(async () => {
  let phase = "loading";
  const updates = new EventTarget();
  const wait = async (key, predicate) => {
    phase = key;
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start > 10000) throw new Error("timeout_" + key);
      await new Promise((resolve) => {
        const observer = new MutationObserver(done);
        const timer = setTimeout(done, 50);
        function done() {
          observer.disconnect();
          updates.removeEventListener("change", done);
          clearTimeout(timer);
          resolve();
        }
        observer.observe(document.documentElement, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        updates.addEventListener("change", done);
      });
    }
  };
  const stage = async (name) => {
    location.hash = name;
    await wait(name, () => location.hash === "#ack-" + name);
  };
  try {
    location.hash = "ack-loading";
    await wait("app", () =>
      document.querySelector(".model-picker-button:enabled"),
    );
    await wait(
      "workbench_visible",
      () => !document.querySelector(".startup-splash"),
    );
    await stage("ready");
    if (window.__coraxSettingsOnly === true) {
      const { verifySettingsWindow } = await import("/test/settings-window.ts");
      for (const width of [320, 768, 1440]) {
        await stage("width" + width);
        await verifySettingsWindow(wait, width);
      }
      location.hash = "passed";
      return;
    }
    const { verifyLiveProjects } =
      await import("/test/live-projects-window.ts");
    if (window.__coraxLocalHistoryOnly !== true) await verifyLiveProjects(wait);
    const { verifyDraftBinding } =
      await import("/test/draft-binding-window.ts");
    const { verifyApprovalCards } = await import("/test/approval-window.ts");
    const { verifyFollowModel } = await import("/test/follow-model-window.ts");
    const { verifyOffPageImport } =
      await import("/test/off-page-import-window.ts");
    const { verifyInterventionSelection } =
      await import("/test/intervention-selection-window.ts");
    const { verifyReportFollowup } =
      await import("/test/report-followup-window.ts");
    const { verifyLocalHistory } =
      await import("/test/local-history-window.ts");
    const { verifyLocalCompact } =
      await import("/test/local-compact-window.ts");
    const { verifyLocalModelRecovery } =
      await import("/test/local-model-recovery-window.ts");
    const { verifyOldestRecovery } =
      await import("/test/oldest-recovery-window.ts");
    const { verifyLocalClose } = await import("/test/local-close-window.ts");
    const { verifyApiReceipts } = await import("/test/api-response-window.ts");
    const committed = () => updates.dispatchEvent(new Event("change"));
    await verifyInterventionSelection();
    await verifyApprovalCards(wait);
    if (window.__coraxLocalHistoryOnly === true) {
      const { verifyLocalHistory } =
        await import("/test/local-history-window.ts");
      await stage("first");
      for (const language of ["zh-CN", "en-US"]) {
        document.documentElement.lang = language;
        for (const width of [320, 768, 1440]) {
          await stage("width" + width);
          await verifyLocalHistory(wait, committed, language);
        }
      }
      location.hash = "passed";
      return;
    }
    await verifyReportFollowup(wait);
    await verifyFollowModel(wait, committed);
    await verifyOffPageImport(wait, committed);
    await verifyLocalModelRecovery(wait, committed);
    await Promise.race([
      verifyDraftBinding(wait, committed),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("model_hung_" + phase)), 25000),
      ),
    ]);
    await verifyLocalCompact(wait, committed);
    await verifyLocalClose(wait, committed);
    await stage("first");
    for (const language of ["zh-CN", "en-US"]) {
      document.documentElement.lang = language;
      for (const width of [320, 768, 1440]) {
        await stage("width" + width);
        await verifyLocalHistory(wait, committed, language);
        if (width === 1440)
          await verifyOldestRecovery(wait, committed, language);
        verifyApiReceipts(language);
      }
    }
    location.hash = "passed";
  } catch (error) {
    const reason = String(error?.message ?? error)
      .replace(/[^a-zA-Z0-9_]/g, "_")
      .slice(0, 100);
    location.hash =
      "failed:" +
      reason +
      "_" +
      phase.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 35);
  }
})();
