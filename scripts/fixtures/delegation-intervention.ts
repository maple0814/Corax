import { referencePrompt } from "../../apps/runner/src/context/turn-input.js";
import assert from "node:assert/strict";
import {
  isRunFact,
  type CoraxEvent,
  type RunFact,
  type WorkflowGraph,
} from "@corax/protocol";
import type { CodexAppServer } from "../../apps/runner/src/codex/app-server.js";
import { prepareFollowup } from "./analysis-followup.js";
import type { Probe } from "./delegation-runner.js";
import type { delegationObserver } from "./delegation-observer.js";

function journal(events: CoraxEvent[]) {
  return events
    .filter((e) => e.type === "run.fact")
    .map((e) => e.payload)
    .filter(isRunFact);
}

export async function retryWorker(
  { events, command, wait }: Pick<Probe, "events" | "command" | "wait">,
  observer: ReturnType<typeof delegationObserver>,
  scope: { sessionId: string; revisionId: string; hash: string },
  unexpected: () => boolean,
) {
  const bound = () => journal(events).filter((f) => f.state === "bound");
  await wait(
    () =>
      unexpected() ||
      journal(events).length > 5 ||
      (bound().length === 2 && bound().every((f) => observer.active(f))),
  );
  const both = bound();
  const sibling = both.find((x) => x.stepId === "s1");
  const worker = both.find((x) => x.stepId === "s2");
  assert(
    !unexpected() &&
      sibling &&
      worker &&
      both.length === 2 &&
      journal(events).length === 5,
  );
  assert(
    sibling.nativeThread !== worker.nativeThread &&
      sibling.nativeTurn !== worker.nativeTurn,
  );
  const action = {
    ...scope,
    type: "attempt.retry" as const,
    runId: worker.runId,
    stepId: "s2",
    attempt: 1,
  };
  await command({ ...action, runId: "wrong-run" }, "run_refused");
  assert(!unexpected() && observer.active(sibling) && observer.active(worker));
  observer.select(worker);
  await command(action);
  await command(action, "run_refused");
  await wait(
    () =>
      unexpected() ||
      bound().length === 3 ||
      journal(events).some((f) => f.state === "failed"),
  );
  const second = bound().find((f) => f.attempt === 2);
  assert(
    !unexpected() &&
      second?.stepId === "s2" &&
      second.nativeThread !== worker.nativeThread &&
      second.nativeTurn !== worker.nativeTurn,
  );
  await command({ ...action, type: "attempt.stop" }, "run_refused");
  console.log(
    "retry: both active, wrong run, duplicate and stale stop rejected, replacement bound",
  );
}

export function firstAttempt(
  facts: RunFact[],
  model: string,
  thread: string,
  turns: Set<string>,
) {
  const rows = facts.filter((f) => f.stepId === "s2" && f.attempt === 1);
  assert.deepEqual(
    rows.map((f) => f.state),
    ["dispatch", "bound", "stopping", "retry"],
  );
  assert(
    rows.every(
      (f) =>
        f.model === model && f.harness === "codex" && f.identity === "0.177.4",
    ),
  );
  assert.deepEqual(rows[0].inputs, []);
  assert.equal(rows[2].detail, "retry_requested");
  const bound = rows[1];
  assert(
    bound.nativeThread &&
      bound.nativeThread !== thread &&
      bound.nativeTurn &&
      !turns.has(bound.nativeTurn),
  );
  turns.add(bound.nativeTurn);
  return rows[3].index;
}

export async function askAboutRetry(
  probe: Pick<Probe, "events" | "command" | "wait">,
  codex: CodexAppServer,
  observer: ReturnType<typeof delegationObserver>,
  graph: WorkflowGraph,
  facts: RunFact[],
  main: { sessionId: string; threadId: string; model: string },
  failed: () => boolean,
) {
  const { sessionId, threadId, model } = main;
  const feedback = await prepareFollowup(probe, graph, threadId, model, facts);
  const start = codex.startTurn.bind(codex);
  let calls = 0;
  codex.startTurn = async (id, prompt, selection, mode, references) => {
    assert(
      !failed() && ++calls === 1 && id === threadId && !selection && !mode,
    );
    assert.equal(codex.threadModel(id), model);
    assert.equal(referencePrompt(prompt, references ?? {}), feedback.prompt);
    return start(id, prompt, selection, mode, references);
  };
  observer.allowFollowup(threadId);
  codex.on("notification", feedback.observe);
  const turn = await feedback.send(sessionId, failed);
  assert.equal(calls, 1);
  assert.deepEqual(journal(probe.events), facts);
  observer.verify(probe.events);
  return { turn, replay: feedback.replay };
}
