import type { ConversationUiState } from "../src/app/conversation-state.js";
import { translate, type Language } from "../src/i18n/index.js";
import { comparisonFixture } from "./workflow-comparison-fixture.js";

export async function verifyReporterNavigation(
  render: (
    state: ConversationUiState,
    language: Language,
    connected: boolean,
  ) => Promise<void>,
  one: (query: string) => HTMLElement | null,
  click: (query: string) => Promise<void>,
) {
  const link = ".reporter-link";
  const workflow = '[data-panel="workflow"]';
  for (const language of ["zh-CN", "en-US"] as const) {
    const { state, report } = comparisonFixture("after");
    state.threadId = "root";
    const rows = state.instances!;
    const reporter = rows.find((r) => r.role === "reporter")!;
    const first = translate(language, "instanceFirstEvent").replace(
      "{number}",
      String(reporter.firstSeq),
    );
    const role = translate(language, "instance_reporter");
    const missing = translate(language, "reporterUnverified");
    const verifyLink = () => {
      if (
        one(link)?.getAttribute("aria-label") !==
        `${translate(language, "workflowLocate")} · ${role} · ${first}`
      )
        throw Error("reporter_link");
    };
    const verifyTarget = () => {
      const detail = one(".instance-detail");
      if (
        one(".instance-detail > small")?.textContent !== "independent review" ||
        !detail?.textContent?.includes(role) ||
        !detail.textContent.includes(first) ||
        !detail.textContent.includes(translate(language, "reporterInput")) ||
        one(".instance-attempt, .attempt-actions")
      )
        throw Error("reporter_wrong_target");
    };
    const trimmed = { ...state, instances: rows.filter((r) => r !== reporter) };
    for (const panel of ["workflow", "implementation"]) {
      if (panel === "implementation")
        await click('[data-panel="implementation"]');
      await render(trimmed, language, false);
      const content = one(".agent-monitor")?.textContent;
      if (
        one(link) ||
        !content?.includes("fixture-opinion") ||
        !content.includes(missing)
      )
        throw Error("reporter_missing_binding");
      await render(state, language, false);
      verifyLink();
      if (panel === "implementation")
        await click(".implementation-panel > .attempt-actions button");
      await click(link);
      verifyTarget();
      if (document.activeElement !== one(".instance-detail"))
        throw Error("reporter_detail_focus");
      await click('[data-panel="context"]');
      verifyTarget();
      if (panel === "implementation") {
        await render(
          { ...state, implementations: [report, { ...report, id: "newer" }] },
          language,
          false,
        );
        await click(".diagram-return");
        verifyLink();
        if (
          document.activeElement !== one(link) ||
          (one(".implementation-panel .diagram-version") as HTMLButtonElement)
            ?.value !== report.id ||
          !one('.diagram-list button[aria-pressed="true"]') ||
          one(
            '.implementation-panel > .attempt-actions button[aria-pressed="true"]',
          )?.textContent !== translate(language, "diagramSequence") ||
          one(".implementation-panel > details[open]")
        )
          throw Error("reporter_return");
      } else if (one(".diagram-return")) throw Error("reporter_wrong_origin");
      await click(workflow);
    }
    const other = structuredClone(state);
    const plan = other.plans!.at(-1)!;
    plan.revision.workspace = plan.review!.workspace = "elsewhere";
    await render(other, language, true);
    if (one(link)) throw Error("reporter_wrong_workspace");
  }
}
