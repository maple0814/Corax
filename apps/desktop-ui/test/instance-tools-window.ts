import type { ConversationUiState } from "../src/app/conversation-state.js";
import { translate, type Language } from "../src/i18n/index.js";
import { nativeReportFixture } from "./native-report-fixture.js";

type Render = (
  state: ConversationUiState,
  key: string,
  language: Language,
  context: boolean,
  connected: boolean,
) => void;

export function verifyInstanceTools(host: HTMLElement, render: Render) {
  const { before, after } = nativeReportFixture();
  for (const language of ["zh-CN", "en-US"] as const) {
    const show = (
      state: ConversationUiState,
      context: boolean,
      connected = true,
      key = "main:first",
    ) => {
      render(state, key, language, context, connected);
      const details = host.querySelector<HTMLDetailsElement>(".instance-tools");
      if (!details) throw new Error("instance_tools_absent");
      details.open = true;
      return details;
    };
    for (const context of [true, false]) {
      const first = show(before, context);
      first.querySelector<HTMLDetailsElement>(".execution-preview")!.open =
        true;
      if (
        !first.innerText.includes("first-only") ||
        !first.innerText.includes("#2 · #4") ||
        !first.innerText.includes(translate(language, "activityLimit")) ||
        first.querySelectorAll(".execution-preview").length !== 32
      )
        throw new Error("instance_tools_receipt");
      const clipped = show(after, context);
      const count = translate(language, "diagramToolsClipped")
        .replace("{count}", "32")
        .replace("{shown}", "0");
      if (
        !clipped.innerText.includes(count) ||
        clipped.querySelector(".execution-preview") ||
        clipped.textContent?.includes("later-only")
      )
        throw new Error("instance_tools_clipped");
      const last = show(after, context, true, "main:last");
      if (
        !last.textContent?.includes("later-only") ||
        last.textContent.includes("first-only") ||
        last.querySelector(".execution-preview[open]")
      )
        throw new Error("instance_tools_switch");
      verifyBoundaries(before, context, language, show);
      const api = structuredClone(before);
      api.instances![0].api = true;
      render(api, "main:first", language, context, true);
      if (host.querySelector(".instance-tools, .execution-preview"))
        throw new Error("instance_tools_api");
    }
  }
}

function verifyBoundaries(
  before: ConversationUiState,
  context: boolean,
  language: Language,
  show: (
    state: ConversationUiState,
    context: boolean,
    connected?: boolean,
  ) => HTMLElement,
) {
  const live = structuredClone(before);
  const main = live.instances![0];
  const row = live.activities.find((x) => x.execution?.itemId === "tool-0")!;
  const tool = row.execution!;
  tool.statusSeq = main.nativeReceipt!.end!;
  if (show(live, context).textContent?.includes("first-only"))
    throw new Error("instance_tools_after_end");
  tool.statusSeq = 4;
  tool.tool.status = "running";
  row.detail = "working";
  const status = () => translate(language, "turnStateUnknown");
  if (!show(live, context).innerText.includes(status()))
    throw new Error("instance_tools_unconfirmed");
  main.state = "running";
  delete main.end;
  delete main.nativeReceipt!.end;
  if (
    !show(live, context, false).innerText.includes(status()) ||
    show(live, context).innerText.includes(status())
  )
    throw new Error("instance_tools_disconnect");
  tool.tool = {
    kind: "file",
    status: "declined",
    changes: [{ path: "rejected.ts", operation: "update" }],
    truncated: false,
  };
  row.detail = "activityDeclined";
  const files = show(live, context);
  if (
    !files.innerText.includes(translate(language, "activityDeclined")) ||
    files.querySelector(".execution-change code")?.textContent !==
      "rejected.ts" ||
    files.textContent?.includes("first-only")
  )
    throw new Error("instance_tools_file");
}
