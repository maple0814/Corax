import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { defaultPolicy, isRunFact } from "@corax/protocol";
import { sameNameProjects } from "./fixtures/same-name-projects.js";
import {
  type Client,
  addTarget,
  confirm,
  excludes,
  textOnly,
} from "./fixtures/context-projects.js";
import {
  fileDigest,
  approveInput,
  assertFileReceipt,
  materials,
  sameNameFile as file,
  toolReceipt,
  type Materials,
} from "./fixtures/context-file-scenario.js";

async function inspect(client: Client, own: Materials, other: Materials) {
  const { agent, send } = client;
  const requests: string[] = [];
  agent.models = [{ id: "known", name: "Known", efforts: [], isDefault: true }];
  agent.generateCandidate = async (prompt, _model, _signal, bound) => {
    requests.push(prompt);
    bound?.({ nativeThread: "candidate", nativeTurn: "call" });
    return JSON.stringify({ summary: "ok", files: [] });
  };
  const policy = {
    ...defaultPolicy,
    report: "manual" as const,
    mode: "manual" as const,
  };
  assert((await send({ type: "policy.set", policy })).ok);
  const { sessionId } = await send({ type: "session.create" });
  assert(sessionId);
  await confirm(client, "workspace", "locale", own.workspace);
  await toolReceipt(client, sessionId, own.output);
  await approveInput(client, sessionId, file);
  assert.equal(requests.length, 1);
  assert(requests[0]!.includes(own.body));
  excludes(requests, [
    own.output,
    own.rules,
    own.standards,
    own.workspace,
    ...Object.values(other),
  ]);
  excludes(agent.prompts, [own.body, own.output, ...Object.values(other)]);
  assert.equal(readFileSync(join(agent.own.cwd, file), "utf8"), own.body);
  const target = await addTarget(client);
  const preview = await send({ type: "agent.handoff", sessionId, target });
  assert(preview.handoff?.summary.includes("read result"), preview.error?.code);
  excludes(preview, [...Object.values(own), ...Object.values(other)]);
  return sessionId;
}

async function checkReplay(
  { send }: Client,
  sessionId: string,
  own: Materials,
  other: Materials,
) {
  const { events, replayComplete } = await send({
    type: "session.replay",
    sessionId,
    lastSeq: 0,
  });
  assert(events && replayComplete);
  const facts = events
    .filter((e) => e.type === "run.fact")
    .map((e) => e.payload)
    .filter(isRunFact);
  assert.equal(facts.at(-1)?.state, "completed");
  assertFileReceipt(facts, own.body);
  const tools = events.filter((e) => e.type === "activity.updated");
  assert.equal(
    tools.find((e) => e.payload.kind === "output")?.payload.delta,
    own.output,
  );
  assert.equal(
    tools.find((e) => e.payload.kind === "command")?.payload.exitCode,
    0,
  );
  assert(
    tools.every(
      (e) => e.turnId === events.find((e) => e.type === "turn.started")?.turnId,
    ),
  );
  excludes(events, [
    own.body,
    own.workspace,
    own.rules,
    own.standards,
    ...Object.values(other),
    fileDigest(other.body),
  ]);
  return events;
}

for (const source of ["native", "corax"] as const)
  test(`F1 ${source}: approved identical filenames resolve per workspace, tool receipts never become file inputs or handoff text`, async (t) => {
    const { a, b, launch } = sameNameProjects(t, source);
    const left = materials(a.cwd),
      right = materials(b.cwd);
    const first = await launch(a, b, textOnly([], "unused"));
    const aid = await inspect(first, left, right);
    const before = await checkReplay(first, aid, left, right);
    const second = await launch(b, a, textOnly([], "unused"));
    const bid = await inspect(second, right, left);
    await checkReplay(second, bid, right, left);
    writeFileSync(join(a.cwd, file), right.body);
    const restored = await launch(a, b);
    if (source === "corax") {
      const opened = await restored.send({
        type: "session.open",
        sessionId: aid,
      });
      assert.equal(opened.continuation, "local");
      assert.equal(opened.threadId, before[0]?.threadId);
    }
    assert.deepEqual(await checkReplay(restored, aid, left, right), before);
    assert.equal(restored.agent.threadStarts, 0);
    assert.deepEqual(restored.agent.calls, []);

    // A cold reopen must resolve a new approved read against the current
    // workspace bytes. The old replay remains immutable, and the same-name
    // file from the other workspace must not be used as a fallback source.
    restored.agent.models = [
      { id: "known", name: "Known", efforts: [], isDefault: true },
    ];
    await approveInput(restored, aid, file);
    const afterReply = await restored.send({
      type: "session.replay",
      sessionId: aid,
      lastSeq: 0,
    });
    assert(afterReply.events && afterReply.replayComplete);
    assert.deepEqual(afterReply.events.slice(0, before.length), before);
    const dispatches = afterReply.events
      .filter((event) => event.type === "run.fact")
      .map((event) => event.payload)
      .filter(isRunFact)
      .filter((fact) => fact.state === "dispatch")
      .map((fact) => fact.inputs);
    assert.deepEqual(dispatches, [
      [
        {
          file,
          bytes: Buffer.byteLength(left.body),
          sha256: fileDigest(left.body),
        },
      ],
      [
        {
          file,
          bytes: Buffer.byteLength(right.body),
          sha256: fileDigest(right.body),
        },
      ],
    ]);
  });
