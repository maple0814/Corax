import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { defaultPolicy, isRunFact } from "@corax/protocol";
import { sameNameProjects } from "./fixtures/same-name-projects.js";
import {
  addTarget,
  ask,
  confirm,
  excludes,
  replay,
  textOnly,
} from "./fixtures/context-projects.js";
import {
  approveInput,
  assertFileReceipt,
  materials,
  sameNameFile,
  toolReceipt,
  type Materials,
} from "./fixtures/context-file-scenario.js";

type Project = ReturnType<typeof sameNameProjects>["a"];
type Client = Awaited<
  ReturnType<ReturnType<typeof sameNameProjects>["launch"]>
>;

function setupCandidate(client: Client, requests: string[]) {
  client.agent.models = [
    { id: "known", name: "Known", efforts: [], isDefault: true },
  ];
  client.agent.generateCandidate = async (prompt, _model, _signal, bound) => {
    requests.push(prompt);
    bound?.({ nativeThread: "candidate", nativeTurn: "call" });
    return JSON.stringify({ summary: "ok", files: [] });
  };
}

async function runProject(
  client: Client,
  own: Project,
  other: Project,
  ownData: Materials,
  otherData: Materials,
  source: "native" | "corax",
) {
  const requests: string[] = [];
  setupCandidate(client, requests);
  assert(
    (
      await client.send({
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          mode: "manual",
          report: "manual",
        },
      })
    ).ok,
  );
  const created = await client.send({ type: "session.create" });
  assert(created.sessionId && created.threadId);
  const memoryId = await confirm(
    client,
    "workspace",
    "locale",
    ownData.workspace,
  );
  assert.equal(
    (await client.send({ type: "extension.manage", action: "enable" }))
      .extension?.state,
    "active",
  );

  const skillInput = `/skill review ${own.marker}`;
  const skillPrompt = await ask(client, created.sessionId, skillInput);
  for (const value of [
    ownData.rules,
    ownData.standards,
    ownData.workspace,
    "corax://review/checklist",
    own.marker,
  ])
    assert(skillPrompt.includes(value), `missing own source ${value}`);
  excludes(skillPrompt, [other.marker, ...Object.values(otherData)]);

  await toolReceipt(client, created.sessionId, ownData.output);
  await approveInput(client, created.sessionId, sameNameFile);
  assert.equal(requests.length, 1);
  assert(requests[0]!.includes(ownData.body));
  excludes(requests, [
    ownData.output,
    ownData.rules,
    ownData.standards,
    ownData.workspace,
    ...Object.values(otherData),
  ]);
  excludes(client.agent.prompts, [
    ownData.body,
    ownData.output,
    ...Object.values(otherData),
  ]);

  const handoffMarker = `F1_HANDOFF_${ownData.project}`;
  await ask(client, created.sessionId, handoffMarker);
  const target = await addTarget(client);
  const preview = await client.send({
    type: "agent.handoff",
    sessionId: created.sessionId,
    target,
  });
  const handoff = preview.handoff;
  assert.ok(handoff);
  assert(handoff.summary.includes(handoffMarker));
  assert(handoff.summary.includes(own.marker));
  assert(handoff.summary.includes("read result"));
  excludes(preview, [
    other.marker,
    ownData.rules,
    ownData.standards,
    ownData.workspace,
    ownData.body,
    ownData.output,
    ...Object.values(otherData),
  ]);

  const snapshot = await client.send({
    type: "session.replay",
    sessionId: created.sessionId,
    lastSeq: 0,
  });
  assert(snapshot.events && snapshot.replayComplete);
  const facts = snapshot.events
    .filter((event) => event.type === "run.fact")
    .map((event) => event.payload)
    .filter(isRunFact);
  assertFileReceipt(facts, ownData.body);
  const toolEvents = snapshot.events.filter(
    (event) => event.type === "activity.updated",
  );
  assert.equal(
    toolEvents.find((event) => event.payload.kind === "output")?.payload.delta,
    ownData.output,
  );
  assert.equal(
    toolEvents.find((event) => event.payload.kind === "command")?.payload
      .exitCode,
    0,
  );
  excludes(snapshot.events, [
    ownData.body,
    ownData.workspace,
    ownData.rules,
    ownData.standards,
    ...Object.values(otherData),
  ]);

  const starts = await replay(client, created.sessionId);
  assert(starts.length >= 4);
  for (const start of starts) assert.deepEqual(start.scopes, ["workspace"]);
  const historyCursors = starts.map(({ audit }) => {
    const fragment = audit.fragments.find(
      (entry) => entry.source === "history",
    );
    assert.equal(fragment?.scope, "run");
    assert.equal(fragment?.trust, "external");
    assert.equal(fragment?.priority, 40);
    assert.equal(fragment?.provenance, "session.events");
    assert.equal(fragment?.persistBody, false);
    assert(fragment?.state);
    return audit.historyThroughSeq;
  });
  if (source === "native") {
    assert.deepEqual(
      historyCursors,
      historyCursors.map(() => 0),
    );
    for (const start of starts)
      assert.equal(
        start.audit.fragments.find((entry) => entry.source === "history")
          ?.state,
        "empty",
      );
  } else {
    assert(historyCursors.some((cursor) => cursor > 0));
    for (let i = 1; i < historyCursors.length; i++)
      assert(historyCursors[i]! >= historyCursors[i - 1]!);
  }
  for (const source of [
    ["agents", "AGENTS.md"],
    ["standards", "docs/ENGINEERING_STANDARDS.md"],
    ["memory", "memory.confirm"],
  ] as const) {
    const fragment = starts[0]!.audit.fragments.find(
      (entry) => entry.source === source[0],
    );
    assert.equal(fragment?.provenance, source[1]);
    assert.equal(fragment?.state, "included");
  }
  assert.equal(
    starts[0]!.audit.fragments.find((entry) => entry.source === "skill")
      ?.provenance,
    "review:resources/read",
  );
  return {
    sessionId: created.sessionId,
    threadId: created.threadId,
    memoryId,
    events: snapshot.events,
    contextStarts: starts,
    handoffMarker,
  };
}

for (const source of ["native", "corax"] as const)
  test(`F1 ${source}: two workspace source records, file inputs, memory revocation, handoff and restart stay bound`, async (t) => {
    const { a, b, launch } = sameNameProjects(t, source);
    const left = materials(a.cwd);
    const right = materials(b.cwd);
    const leftClient = await launch(a, b, textOnly([], "unused"));
    const leftState = await runProject(leftClient, a, b, left, right, source);

    const rightClient = await launch(b, a, textOnly([], "unused"));
    assert.deepEqual(
      (await rightClient.send({ type: "memory.list" })).memories,
      [],
    );
    const foreignOpen = await rightClient.send({
      type: "session.open",
      sessionId: leftState.sessionId,
    });
    assert.equal(foreignOpen.error?.code, "session_not_found");
    assert.equal(
      (
        await rightClient.send({
          type: "memory.revoke",
          id: leftState.memoryId,
        })
      ).error?.code,
      "memory_refused",
    );
    const rightState = await runProject(rightClient, b, a, right, left, source);

    writeFileSync(join(a.cwd, sameNameFile), right.body);
    const restoredLeft = await launch(a, b);
    const openedLeft = await restoredLeft.send({
      type: "session.open",
      sessionId: leftState.sessionId,
    });
    assert.equal(
      openedLeft.continuation,
      source === "corax" ? "local" : "resume",
    );
    assert.equal(openedLeft.threadId, leftState.threadId);
    assert.deepEqual(
      (
        await restoredLeft.send({
          type: "session.replay",
          sessionId: leftState.sessionId,
          lastSeq: 0,
        })
      ).events,
      leftState.events,
    );
    assert.deepEqual(
      await replay(restoredLeft, leftState.sessionId),
      leftState.contextStarts,
    );
    assert(
      (
        await restoredLeft.send({
          type: "memory.revoke",
          id: leftState.memoryId,
        })
      ).ok,
    );
    const changedRule = `revised-${left.rules}`;
    writeFileSync(join(a.cwd, "AGENTS.md"), changedRule);
    const afterRevoke = await ask(
      restoredLeft,
      leftState.sessionId,
      "after revocation",
    );
    assert(afterRevoke.includes(changedRule));
    assert(!afterRevoke.includes(left.workspace));
    excludes(afterRevoke, [
      b.marker,
      ...Object.values(right),
      rightState.handoffMarker,
    ]);
    assert.equal(restoredLeft.agent.threadStarts, source === "corax" ? 1 : 0);
    const leftUpdated = await replay(restoredLeft, leftState.sessionId);
    assert.deepEqual(
      leftUpdated.slice(0, leftState.contextStarts.length),
      leftState.contextStarts,
    );
    assert.deepEqual(leftUpdated.at(-1)?.scopes, undefined);
    assert(
      !leftUpdated
        .at(-1)
        ?.audit.fragments.some(
          (entry) => entry.source === "memory" && entry.state === "included",
        ),
    );

    const restoredRight = await launch(b, a);
    const openedRight = await restoredRight.send({
      type: "session.open",
      sessionId: rightState.sessionId,
    });
    assert.equal(
      openedRight.continuation,
      source === "corax" ? "local" : "resume",
    );
    assert.equal(openedRight.threadId, rightState.threadId);
    assert.deepEqual(
      (
        await restoredRight.send({
          type: "session.replay",
          sessionId: rightState.sessionId,
          lastSeq: 0,
        })
      ).events,
      rightState.events,
    );
    assert.deepEqual(
      await replay(restoredRight, rightState.sessionId),
      rightState.contextStarts,
    );
    const active = (await restoredRight.send({ type: "memory.list" })).memories
      ?.filter((record) => record.state === "active")
      .map((record) => record.value);
    assert.deepEqual(active, [right.workspace]);
    const rightAfterRestart = await ask(
      restoredRight,
      rightState.sessionId,
      "after restart",
    );
    assert(rightAfterRestart.includes(right.workspace));
    assert(!rightAfterRestart.includes(left.workspace));
    excludes(rightAfterRestart, [
      a.marker,
      ...Object.values(left),
      leftState.handoffMarker,
    ]);
    const rightStarts = await replay(restoredRight, rightState.sessionId);
    assert.deepEqual(rightStarts.at(-1)?.scopes, ["workspace"]);
  });
