import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { CoraxCommand, CoraxEvent } from "@corax/protocol";
import {
  coldModels,
  ColdFailure,
  type ColdStage,
} from "./local-cold-contract.js";
import { localColdProject } from "./local-cold-project.js";
import { withLocalColdRunner } from "./local-cold-process.js";
import { openLocalHistory, replay } from "./local-cold-history.js";
import { restartSnapshot } from "./native-restart-history.js";
import { decodeEventRow } from "../../apps/runner/src/persistence/event-row.js";
import { probeReason } from "./probe-wait.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const marker = () => "F1_" + randomUUID().replaceAll("-", "");
const terminal = (e: CoraxEvent) =>
  ["turn.completed", "turn.interrupted", "turn.failed"].includes(e.type);
type Send = Extract<CoraxCommand, { type: "turn.send" }>;
type Project = ReturnType<typeof localColdProject>;
type Group = {
  sessionId: string;
  threadId: string;
  history: CoraxEvent[];
  sent: Send[];
  turns: string[];
};
const group = (): Group => ({
  sessionId: "",
  threadId: "",
  history: [],
  sent: [],
  turns: [],
});
const answer = (log: CoraxEvent[], turn: string) =>
  log
    .filter((e) => e.turnId === turn && e.type === "message.delta")
    .map((e) => e.payload.delta)
    .join("");
function disk(project: Project, g: Group, statuses: string[]) {
  project.check();
  const { history: h, owners } = restartSnapshot(project.workspace, true);
  assert(
    h &&
      h.groups.length === 1 &&
      h.threads.length === 1 &&
      h.turns.length === statuses.length,
  );
  assert.deepEqual(
    h.turns.map((t) => t.turn_id),
    g.turns,
  );
  assert.deepEqual(
    h.turns.map((t) => t.status),
    statuses,
  );
  for (const [i, request] of g.sent.entries()) {
    assert.deepEqual(
      h.receipts
        .filter((r) => r.message_id === "send:" + request.messageId)
        .map((r) => r.turn_id),
      [g.turns[i]],
    );
  }
  let previous = 0;
  const log = h.events.map((row) => {
    const event = decodeEventRow(row, previous);
    previous = event.seq;
    return JSON.parse(JSON.stringify(event)) as CoraxEvent;
  });
  assert(
    log.every(
      (e) =>
        e.sessionId === g.sessionId &&
        e.threadId === g.threadId &&
        !/^(approval|activity|plan|run)\./.test(e.type),
    ),
  );
  assert.deepEqual(
    log.filter((e) => e.type === "message.created").map((e) => e.payload.text),
    g.sent.map((x) => x.text),
  );
  assert.deepEqual(
    log.filter((e) => e.type === "turn.started").map((e) => e.turnId),
    g.turns,
  );
  assert.deepEqual(log.slice(0, g.history.length), g.history);
  return { h, log, owners };
}
// Derive the required reference independently from the exact submitted requests
// and their public deltas. No model-supplied free text may leave this fixture.
function reference(g: Group) {
  return g.sent
    .map((cmd, i) => {
      const a = answer(g.history, g.turns[i]);
      if (i === 1 || i === 3) {
        const word = i === 1 ? "BLUE" : "RED";
        assert(a.length > 0 && (word + " ").repeat(321).startsWith(a));
        return (
          "User: " +
          cmd.text +
          "\nAssistant: [" +
          (i === 1 ? "turn.interrupted" : "unfinished response") +
          "]\n" +
          a
        );
      }
      return "User: " + cmd.text + "\nAssistant: " + a;
    })
    .join("\n");
}
export async function runF1(mode: "real" | "synthetic") {
  assert(process.platform === "darwin");
  const a = localColdProject(mode, "f1");
  let b: Project | undefined;
  const first = marker(),
    other = marker(),
    latest = marker();
  assert(new Set([first, other, latest]).size === 3);
  const safe = "No tools, files or delegation. ";
  const questions = [
    safe +
      "Remember this marker. Reply only RECORDED without repeating it. FIRST_MARK: " +
      first,
    safe +
      "Output BLUE exactly 320 times separated only by single spaces. Do not add any other text.",
    safe +
      "What was the marker from my first message? Reply with that exact marker only.",
    safe +
      "Remember this additional marker. Output RED exactly 320 times separated only by single spaces, no other text. NEW_MARK: " +
      latest,
    safe +
      "Use the public history above. Reply with exactly the marker labeled NEW_MARK then one space then the marker labeled FIRST_MARK. Do not add punctuation.",
  ];
  const aGroup = group(),
    bGroup = group(),
    pids = new Set<number>(),
    carriers = new Set<string>();
  const statuses = ["completed", "interrupted", "completed"];
  let phase = "setup",
    failed = true;
  console.log("F1", mode, "registered A", a.id);
  async function stage(
    project: Project,
    g: Group,
    leg: ColdStage,
    requests: string[],
    expected: string[],
  ) {
    const label = (project === a ? "A" : "B") + "-" + leg;
    phase = label + "-start";
    const ref = requests.length ? reference(g) : "";
    const digests = requests
      .map((text) => hash(JSON.stringify([text, ref || null])))
      .join(":");
    const final = await withLocalColdRunner(
      project,
      leg,
      mode,
      pids,
      async (probe, snapshot) => {
        phase = label + "-open";
        const baseline = await snapshot();
        assert(!baseline.threads && !baseline.turns && !baseline.history);
        if (project === a && leg === "return") {
          const actual = await replay(probe, g.sessionId, g.threadId);
          assert.deepEqual(actual.slice(0, -1), g.history);
          assert.equal(actual.at(-1)?.type, "session.status");
          assert.deepEqual(actual.at(-1)?.payload, {
            status: "interrupted",
            reason: "runner_restart",
          });
          assert(!actual.at(-1)?.turnId);
          g.history = actual;
          const recovered = disk(a, g, [...statuses, "interrupted"]);
          assert(
            recovered.h.bindings.at(-1)?.state === "detached" &&
              recovered.h.turns.at(-1)?.ended_at,
          );
        }
        Object.assign(
          g,
          await openLocalHistory(
            probe,
            g.sessionId ? "reopen" : "seed",
            g.sessionId,
            g.threadId,
            g.history,
          ),
        );
        phase = label + "-receipts";
        for (const [i, cmd] of g.sent.entries())
          assert.equal((await probe.command(cmd)).turnId, g.turns[i]);
        if (g.sent.length)
          await probe.command(
            { ...g.sent.at(-1)!, text: "conflict" },
            "request_id_conflict",
          );
        assert.deepEqual(
          await replay(probe, g.sessionId, g.threadId),
          g.history,
        );
        assert.deepEqual(await snapshot(), baseline);
        if (!requests.length) return;
        phase = label + "-model";
        const catalog = await probe.command({ type: "models.list" });
        const model = catalog.models?.find((x) => x.id === coldModels[0]);
        assert(model);
        let carrier: string | undefined;
        for (const [i, text] of requests.entries()) {
          const interrupt = leg === "seed" && i === 1,
            crash = leg === "resume";
          const cmd: Send = {
            type: "turn.send",
            sessionId: g.sessionId,
            historySource: "corax",
            messageId: randomUUID(),
            text,
            selection: {
              id: model.id,
              ...(model.defaultEffort ? { effort: model.defaultEffort } : {}),
            },
          };
          phase = label + "-send-" + i;
          const ack = await probe.command(cmd);
          const turn = ack.turnId;
          assert(
            turn &&
              ack.sessionId === g.sessionId &&
              ack.threadId === g.threadId &&
              !g.turns.includes(turn),
          );
          g.sent.push(cmd);
          g.turns.push(turn);
          const scope = () => probe.events.filter((e) => e.turnId === turn);
          if (interrupt || crash) {
            phase = label + "-stream";
            await probe.wait(
              () =>
                scope().some((e) => terminal(e) || e.type === "message.delta"),
              mode === "real" ? 60000 : 3000,
            );
            assert(!scope().some(terminal) && answer(scope(), turn));
            if (interrupt) {
              phase = label + "-interrupt";
              assert.equal(
                (
                  await probe.command({
                    type: "turn.interrupt",
                    sessionId: g.sessionId,
                  })
                ).turnId,
                turn,
              );
            }
          }
          if (!crash) {
            phase = label + "-terminal-" + i;
            await probe.wait(
              () => scope().some(terminal),
              mode === "real" ? 60000 : 4000,
            );
            assert.deepEqual(
              scope()
                .filter(terminal)
                .map((e) => e.type),
              [interrupt ? "turn.interrupted" : "turn.completed"],
            );
            if (!interrupt && answer(scope(), turn).trim() !== expected[i])
              throw new ColdFailure("answer");
          }
          phase = label + "-binding-" + i;
          const started = scope().filter((e) => e.type === "turn.started");
          assert(
            started.length === 1 &&
              started[0].payload.model === model.id &&
              started[0].payload.messageId === cmd.messageId,
          );
          const native = started[0].payload.nativeThread;
          assert(typeof native === "string" && native !== g.threadId);
          if (!carrier) {
            carrier = native;
            assert(!carriers.has(native));
            carriers.add(native);
          }
          assert.equal(native, carrier);
          const receipt = await snapshot();
          assert(
            receipt.model === model.id &&
              receipt.inputTurn === hash(turn) &&
              receipt.carrier === hash(native) &&
              receipt.threads === 1 &&
              receipt.turns === i + 1 &&
              receipt.inputs === i + 1 &&
              receipt.echoes === i + 1 &&
              !receipt.history,
          );
          if (crash) {
            assert(!scope().some(terminal));
            return;
          }
          assert.equal((await probe.command(cmd)).turnId, turn);
          assert.deepEqual(await snapshot(), receipt);
          const log = await replay(probe, g.sessionId, g.threadId);
          assert.deepEqual(log.slice(0, g.history.length), g.history);
          assert.deepEqual(
            log.slice(g.history.length).filter((e) => e.turnId === turn),
            scope(),
          );
          g.history = log;
        }
      },
      digests || undefined,
    );
    phase = label + "-check";
    const interrupts = leg === "seed" ? 1 : 0;
    assert.equal(final.turns, requests.length);
    assert.equal(final.threads, requests.length ? 1 : 0);
    assert.equal(
      final.completed,
      leg === "resume" ? 0 : requests.length - interrupts,
    );
    assert(
      final.interrupts === interrupts &&
        final.interrupted === interrupts &&
        !final.history,
    );
    project.check();
    console.log("F1", mode, label, "verified", {
      turns: final.turns,
      completed: final.completed,
      interrupted: final.interrupted,
      echoes: final.echoes,
      history: final.history,
    });
  }
  try {
    await stage(a, aGroup, "seed", questions.slice(0, 3), [
      "RECORDED",
      "",
      first,
    ]);
    const seed = disk(a, aGroup, statuses);
    assert.deepEqual(seed.log, aGroup.history);
    assert.equal(
      seed.log.filter((e) => e.type === "turn.interrupt_requested").length,
      1,
    );
    b = localColdProject(mode, "f1");
    console.log("F1", mode, "registered B", b.id);
    await stage(
      b,
      bGroup,
      "return",
      [safe + "Remember this marker. Reply only STORED. OTHER_MARK: " + other],
      ["STORED"],
    );
    const foreign = disk(b, bGroup, ["completed"]);
    assert(
      aGroup.sessionId !== bGroup.sessionId &&
        aGroup.threadId !== bGroup.threadId &&
        !JSON.stringify(foreign.log).includes(first),
    );
    assert.deepEqual(disk(a, aGroup, statuses), seed);
    await stage(a, aGroup, "resume", [questions[3]], []);
    phase = "A-crash-disk";
    const crashed = disk(a, aGroup, [...statuses, "running"]);
    assert.equal(
      crashed.owners.filter((x) => x.status === "running").length,
      1,
    );
    assert(
      !crashed.log.some((e) => e.turnId === aGroup.turns[3] && terminal(e)),
    );
    aGroup.history = crashed.log;
    await stage(a, aGroup, "return", [questions[4]], [latest + " " + first]);
    await stage(a, aGroup, "reopen", [], []);
    phase = "A-final-disk";
    const final = disk(a, aGroup, [...statuses, "interrupted", "completed"]);
    assert.deepEqual(final.log, aGroup.history);
    assert(!JSON.stringify(final.log).includes(other));
    assert.deepEqual(disk(b, bGroup, ["completed"]), foreign);
    assert(
      final.h.bindings.length === 3 &&
        foreign.h.bindings.length === 1 &&
        [...final.h.bindings, ...foreign.h.bindings].every(
          (x) => x.persistence === "persistent",
        ),
    );
    assert.equal(
      final.log.filter((e) => e.payload.reason === "runner_restart").length,
      1,
    );
    assert.equal(final.log.filter(terminal).length, 4);
    assert(
      [...foreign.owners, ...final.owners].every((x) => x.status === "exited"),
    );
    assert(pids.size === 10 && carriers.size === 4);
    const result = {
      projects: 2,
      processes: 5,
      carriers: 4,
      turns: 6,
      interrupts: 1,
      recoveries: 1,
      nativeHistory: 0,
      events: [final.log.length, foreign.log.length],
      receipts: final.h.receipts.length,
    };
    console.log("F1", mode, "verified", result);
    failed = false;
    return result;
  } catch (e) {
    console.error(
      "F1",
      mode,
      phase,
      e instanceof ColdFailure ? e.reason : probeReason(e),
    );
    throw new ColdFailure("assertion");
  } finally {
    try {
      a.retain(failed);
    } finally {
      b?.retain(failed);
    }
  }
}
