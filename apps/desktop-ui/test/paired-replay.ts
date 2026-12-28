// Opt-in static desktop replay of a stopped paired-provider-smoke run.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  isApiObservation,
  isRunFact,
  remoteRef,
  type CoraxEvent,
  type ApiResponseReceipt,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { ContextInspector } from "../src/features/workbench/ContextInspector.js";
import { DiagramReceipts } from "../src/features/workbench/DiagramReceipts.js";
import { instanceDiagrams } from "../src/features/workbench/instance-diagram.js";
import { reportEvidence } from "../src/features/workbench/workflow-evidence.js";
import { artifactAttempts } from "../src/features/workbench/artifact-attempts.js";
import type { Instance } from "../src/features/workbench/agent-projection.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";
import { checkSidebar } from "./paired-replay-sidebar.js";
import { pairedHistory } from "./paired-replay-source.js";

type Source = ReturnType<typeof pairedHistory>;
const languages = ["zh-CN", "en-US"] as const;
function replay(events: CoraxEvent[]) {
  const { sessionId, threadId } = events[0];
  const apply = (state: ConversationUiState, event: CoraxEvent) =>
    conversationReducer(state, { type: "runner_event", live: false, event });
  const state = events.reduce<ConversationUiState>(apply, {
    ...initialConversationState,
    sessionId,
    threadId,
  });
  assert.equal(events.reduce(apply, state), state);
  return state;
}

function inspector(item: Instance, receipt: ApiResponseReceipt) {
  assert(
    item.api &&
      item.connectionId &&
      item.end &&
      item.state === "completed" &&
      !item.usage,
  );
  assert.deepEqual(item.apiReceipt?.responses, [receipt]);
  const { usage, model } = receipt;
  assert(usage && model && model === item.model);
  for (const language of languages) {
    const t = (key: TranslationKey) => translate(language, key);
    const html = renderToStaticMarkup(
      createElement(ContextInspector, {
        item,
        t,
        language,
        threshold: 80,
        connected: false,
      }),
    );
    assert(
      html.includes(`<code>${item.connectionId}</code>`) &&
        !html.includes("<meter"),
    );
    const section = html
      .split('class="api-response-receipts"')[1]
      ?.split("</section>")[0];
    assert(section && section.includes(`<code>${model}</code>`));
    const cells = Array.from(
      section.matchAll(/<dd>([^<]*)<\/dd>/g),
      (m) => m[1],
    );
    assert.deepEqual(cells, [
      model,
      ...[usage.input, usage.output, usage.total].map((n) =>
        n.toLocaleString(language),
      ),
    ]);
  }
  return [usage.input, usage.output, usage.total];
}

function checkLinks(source: Source, c: ConversationUiState) {
  const report = c.implementations?.[0];
  assert(
    report &&
      report.files.length === 2 &&
      report.actions.length === 4 &&
      report.tests === "unknown" &&
      !report.gaps.length,
  );
  const record = reportEvidence(c, report);
  assert(
    record &&
      record.workspace === source.workspace &&
      record.graph.status === "completed" &&
      record.nodes.length === 2,
  );
  const results = [];
  for (const file of report.files) {
    assert.equal(source.files.get(file.path), file.digest);
    const attempts = artifactAttempts(record, file);
    assert.equal(attempts.length, 1);
    const { attempt, step, action, index } = attempts[0];
    const { target } = attempt;
    assert(
      typeof target === "object" &&
        action === "created" &&
        file.step === step.stepId &&
        index === file.evidence,
    );
    const item = c.instances?.find((i) => i.key === target.key);
    const profile = c.plans?.[0].revision.executors?.find(
      (p) => p.id === step.executorProfileId,
    );
    assert(
      item?.connectionId &&
        item.model &&
        profile?.ref === remoteRef(item.connectionId, item.model),
    );
    const bound = attempt.facts.find((f) => f.state === "bound");
    const result = attempt.facts.find(
      (f) => f.state === "succeeded",
    )?.apiResponse;
    assert(
      item &&
        bound?.callId &&
        result &&
        result.callId === bound.callId &&
        item.thread === bound.callId,
    );
    const link = instanceDiagrams(c, source.workspace, item).get(index);
    assert(
      link?.report === report &&
        report.files[report.actions[link.node].file] === file,
    );
    for (const language of languages) {
      const t = (key: TranslationKey) => translate(language, key);
      const html = renderToStaticMarkup(
        createElement(DiagramReceipts, {
          t,
          file,
          record,
          open: () => assert.fail(),
        }),
      );
      assert(
        html.includes(`${t("workflowLocate")} · ${file.step} · `) &&
          html.includes(`#${index} · ${file.step}`),
      );
    }
    results.push({
      step: file.step,
      index,
      usage: inspector(item, result.receipt),
    });
  }
  return results;
}

function swappedCalls(events: CoraxEvent[]) {
  const calls = events
    .map((e) => e.payload)
    .filter(isRunFact)
    .flatMap((f) => (f.state === "bound" && f.callId ? [f.callId] : []));
  assert.equal(new Set(calls).size, 2);
  const altered = events.map((e) => {
    const f = e.payload;
    if (!isRunFact(f) || !f.apiResponse) return e;
    const callId = calls.find((id) => id !== f.apiResponse?.callId);
    const payload = { ...f, apiResponse: { ...f.apiResponse, callId } };
    assert(isRunFact(payload));
    return { ...e, payload };
  });
  const indices = altered.flatMap((event, i) =>
    event !== events[i] ? [i] : [],
  );
  assert.equal(indices.length, 2);
  // A corrupt prefix blocks later evidence. Change the second receipt alone
  // as well, so its rejection cannot be explained by the first gap.
  for (const changes of [[indices[0]], [indices[1]], indices]) {
    const state = replay(
      events.map((e, i) => (changes.includes(i) ? altered[i] : e)),
    );
    const workers = state.instances?.filter((i) => i.role === "delegated");
    assert(workers?.length === 2);
    const accepted = workers.filter((i) => i.apiReceipt);
    assert.equal(accepted.length, changes.includes(indices[0]) ? 0 : 1);
    if (accepted.length) {
      const first = events[indices[0]].payload;
      assert(
        isRunFact(first) &&
          first.apiResponse &&
          accepted[0].thread === first.apiResponse.callId,
      );
      assert.deepEqual(accepted[0].apiReceipt?.responses, [
        first.apiResponse.receipt,
      ]);
    }
    assert(
      state.runGaps?.length &&
        !reportEvidence(state, state.implementations![0]),
    );
  }
}

function verify() {
  assert.equal(process.argv.length, 5);
  const source = pairedHistory(
    process.argv[2],
    process.argv[3],
    process.argv[4],
  );
  const { events } = source;
  const peak = checkSidebar(events, replay);
  const c = replay(events);
  assert(
    c.instances?.length === 3 &&
      c.facts?.length === 12 &&
      c.workflows?.length === 1 &&
      c.implementations?.length === 1,
  );
  const main = c.instances.find((i) => i.role === "main");
  const event = events.find((e) => e.type === "agent.observed");
  assert(
    main?.connectionId &&
      main.model &&
      c.plans?.[0].revision.plannerRef ===
        remoteRef(main.connectionId, main.model) &&
      event?.turnId &&
      main.turn === event.turnId &&
      isApiObservation(event.payload),
  );
  const usage = inspector(main, event.payload.responses[0]);
  const steps = checkLinks(source, c);
  assert.equal(new Set(steps.map((s) => s.step)).size, 2);
  swappedCalls(events);
  console.log("paired replay verified", {
    events: events.length,
    peak,
    usage,
    steps: JSON.stringify(steps),
    languages,
    rejectedScenarios: 3,
  });
}

try {
  verify();
} catch (error) {
  // Never log a raw assertion, source record, endpoint or response payload.
  const frame =
    error instanceof Error
      ? error.stack?.split("\n").find((s) => s.includes("/paired-replay"))
      : undefined;
  console.error(
    "paired replay stopped",
    error instanceof Error ? error.name : "unknown",
    frame?.match(/paired-replay[^:]*:\d+:\d+/)?.[0],
  );
  process.exitCode = 1;
}
