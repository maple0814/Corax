import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { CoraxCommand, CoraxEvent, ModelSelection } from "@corax/protocol";
import { openLocalHistory, replay } from "./local-cold-history.js";
import {
  ColdFailure,
  coldModels as models,
  modelFor,
  stagesFor,
  type ColdCounts,
  type ColdMode,
  type ColdScenario,
} from "./local-cold-contract.js";
import { localColdProject } from "./local-cold-project.js";
import { withLocalColdRunner } from "./local-cold-process.js";
import { roundtripRequests } from "./local-cold-roundtrip.js";
import { checkWorkflowTurn, verifyWorkflow } from "./workflow-cold-check.js";
import { workflowPolicy, workflowQuestions } from "./workflow-cold-request.js";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const terminal = (e: CoraxEvent) =>
  ["turn.completed", "turn.interrupted", "turn.failed"].includes(e.type);
function empty(counts: ColdCounts) {
  assert(counts.requests > 0);
  assert.deepEqual(
    { ...counts, requests: 0 },
    {
      requests: 0,
      threads: 0,
      turns: 0,
      history: 0,
      inputs: 0,
      echoes: 0,
      markerInputs: 0,
      priorAnswerInputs: 0,
      completed: 0,
      carrier: null,
      markerDigest: null,
      inputTurn: null,
      model: null,
    },
  );
}
export async function runLocalCold(
  mode: ColdMode,
  scenario: Exclude<ColdScenario, "f1"> = "marker",
) {
  const project = localColdProject(mode, scenario);
  const workflow = scenario === "workflow";
  let receipt: Awaited<ReturnType<typeof verifyWorkflow>> | undefined;
  const marker = "COLD_" + randomUUID().replaceAll("-", "");
  const stages = stagesFor(scenario);
  const turns = stages.length - 1;
  const roundtrip =
    scenario === "roundtrip"
      ? roundtripRequests(marker, "COLD_" + randomUUID().replaceAll("-", ""))
      : undefined;
  const messages = Array.from({ length: turns }, () => randomUUID());
  const selections: ModelSelection[] = [];
  const turnIds: string[] = [];
  const counts: ColdCounts[] = [];
  const pids = new Set<number>();
  let sessionId = "",
    threadId = "";
  let history: CoraxEvent[] = [];
  let phase = "startup",
    failed = true;
  let failure: ColdFailure | undefined;
  const send = (
    index: number,
  ): Extract<CoraxCommand, { type: "turn.send" }> => ({
    type: "turn.send",
    historySource: "corax",
    sessionId,
    messageId: messages[index],
    text: roundtrip
      ? roundtrip[index].text
      : workflow
        ? workflowQuestions[index]
        : index === 0
          ? `No tools, no files, no delegation. Remember this reference for the next question. Reply only RECORDED, without the reference. Reference ${marker}`
          : "No tools, no files, no delegation. What reference did I ask you to remember in my first message? Reply only with that reference.",
    selection: selections[index],
  });
  try {
    for (const [index, stage] of stages.entries()) {
      phase = stage + "_startup";
      const result = await withLocalColdRunner(
        project,
        stage,
        mode,
        pids,
        async (probe, snapshot) => {
          const baseline = await snapshot();
          empty(baseline);
          phase = stage + "_open";
          ({ sessionId, threadId, history } = await openLocalHistory(
            probe,
            stage,
            sessionId,
            threadId,
            history,
          ));
          assert.deepEqual(await snapshot(), baseline);
          if (stage === "reopen") {
            phase = "reopen_receipts";
            for (let i = 0; i < turns; i++)
              assert.equal((await probe.command(send(i))).turnId, turnIds[i]);
            await probe.command(
              { ...send(turns - 1), text: "changed request" },
              "request_id_conflict",
            );
            assert.deepEqual(await snapshot(), baseline);
            assert.deepEqual(await replay(probe, sessionId, threadId), history);
            return;
          }
          phase = stage + "_catalog";
          const catalog = await probe.command({ type: "models.list" });
          assert(
            models.every((id) => catalog.models?.some((m) => m.id === id)),
          );
          const model = modelFor(stage);
          const option = catalog.models!.find((m) => m.id === model)!;
          selections[index] = {
            id: option.id,
            ...(option.defaultEffort ? { effort: option.defaultEffort } : {}),
          };
          if (workflow && stage === "seed")
            await probe.command({ type: "policy.set", policy: workflowPolicy });
          phase = stage + "_send";
          const ack = await probe.command(send(index));
          assert(
            ack.turnId &&
              ack.sessionId === sessionId &&
              ack.threadId === threadId &&
              !turnIds.includes(ack.turnId),
          );
          turnIds.push(ack.turnId);
          const scope = () =>
            probe.events.filter((e) => e.turnId === ack.turnId);
          phase = stage + "_terminal";
          await probe.wait(
            () => scope().some(terminal),
            mode === "real" ? 90000 : 5000,
          );
          const terminalEvents = scope().filter(terminal);
          if (
            terminalEvents.length !== 1 ||
            terminalEvents[0].type !== "turn.completed"
          )
            throw new ColdFailure("native_failure");
          phase = stage + "_answer";
          const answer = scope()
            .filter((e) => e.type === "message.delta")
            .map((e) => e.payload.delta)
            .join("")
            .trim();
          const expected = roundtrip
            ? roundtrip[index].answer
            : workflow
              ? stage === "seed"
                ? ""
                : receipt?.answer
              : stage === "seed"
                ? "RECORDED"
                : marker;
          if (
            answer !== expected ||
            (workflow &&
              stage === "seed" &&
              scope().some((e) => e.type === "message.delta"))
          )
            throw new ColdFailure("answer");
          const start = scope().filter((e) => e.type === "turn.started");
          assert(
            start.length === 1 &&
              start[0].payload.messageId === messages[index] &&
              start[0].payload.model === model,
          );
          const evidence = await snapshot();
          assert(
            evidence.threads === 1 &&
              evidence.turns === 1 &&
              evidence.history === 0 &&
              evidence.inputs === 1 &&
              evidence.echoes === 1 &&
              evidence.markerInputs === (workflow ? 0 : 1) &&
              evidence.completed === 1,
          );
          assert(
            evidence.markerDigest === (workflow ? null : hash(marker)) &&
              evidence.workflowDigest === receipt?.digest &&
              evidence.priorAnswerInputs ===
                (stage !== "seed" && !workflow ? 1 : 0) &&
              evidence.model === model &&
              evidence.inputTurn === hash(ack.turnId) &&
              evidence.carrier &&
              evidence.carrier !== hash(threadId),
          );
          assert.equal(
            hash(String(start[0].payload.nativeThread)),
            evidence.carrier,
          );
          assert(!counts.some((c) => c.carrier === evidence.carrier));
          const read = () => replay(probe, sessionId, threadId);
          let committed = await read();
          if (workflow) {
            checkWorkflowTurn(
              committed.slice(history.length),
              receipt?.through ?? 0,
            );
            if (stage === "seed") {
              phase = "seed_proposal_and_run";
              receipt = await verifyWorkflow(
                probe,
                project,
                sessionId,
                model,
                ack.turnId,
                read,
              );
              committed = receipt.log;
            }
          }
          phase = stage + "_receipt";
          assert.equal((await probe.command(send(index))).turnId, ack.turnId);
          assert.deepEqual(await snapshot(), evidence);
          const renewed = await replay(probe, sessionId, threadId);
          assert.deepEqual(renewed, committed);
          assert.deepEqual(renewed.slice(0, history.length), history);
          if (roundtrip) {
            const appended = renewed.slice(history.length);
            assert.deepEqual(
              appended
                .filter((e) => e.type === "message.created")
                .map((e) => [
                  e.payload.messageId,
                  e.payload.role,
                  e.payload.text,
                ]),
              [[messages[index], "user", roundtrip[index].text]],
            );
            assert.deepEqual(
              appended.filter((e) => e.type === "turn.started"),
              start,
            );
            assert.deepEqual(appended.filter(terminal), terminalEvents);
            assert.deepEqual(
              appended.filter((e) => e.type === "message.delta"),
              scope().filter((e) => e.type === "message.delta"),
            );
          }
          assert.equal(
            renewed.filter((e) => e.type === "message.created").length,
            index + 1,
          );
          if (!workflow)
            assert(
              !renewed.some((e) =>
                /^(approval|activity|run|plan)\./.test(e.type),
              ),
            );
          history = renewed;
          console.log(
            "local cold",
            mode,
            scenario,
            stage,
            "answer, model, input and receipt verified",
          );
        },
        roundtrip?.[index]?.expectedDigest ??
          (stage === "resume" ? receipt?.digest : undefined),
      );
      counts.push(result);
      project.check();
    }
    assert(
      pids.size === stages.length * 2 &&
        turnIds.length === turns &&
        counts.length === stages.length,
    );
    assert(
      counts.reduce((n, c) => n + c.threads, 0) === turns &&
        counts.reduce((n, c) => n + c.turns, 0) === turns &&
        counts.every((c) => c.history === 0),
    );
    failed = false;
  } catch (error) {
    const reason = error instanceof ColdFailure ? error.reason : "assertion";
    console.error("local cold", mode, scenario, "stopped", phase, reason);
    failure = new ColdFailure(reason);
  }
  try {
    project.retain(failed);
  } catch {
    console.error("local cold", mode, "retained assets require review");
    failure ??= new ColdFailure("cleanup");
  }
  if (failure) throw failure;
  console.log(
    "local cold",
    mode,
    scenario,
    `verified groups 1 processes ${stages.length} carriers ${turns} turns ${turns} native history 0`,
  );
  return {
    groups: 1,
    processes: stages.length,
    carriers: turns,
    turns,
    nativeHistory: 0,
    counts,
  };
}
