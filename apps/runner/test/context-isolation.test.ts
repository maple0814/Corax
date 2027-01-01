import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { isCoraxEvent } from "@corax/protocol";
import { waitForMessage } from "./fixtures/runner-server.js";
import { sameNameProjects } from "./fixtures/same-name-projects.js";
import {
  type Client,
  addTarget,
  prepare,
  ask,
  mark,
  confirm,
  replay,
  excludes,
  textOnly,
} from "./fixtures/context-projects.js";

for (const source of ["native", "corax"] as const)
  test(`F1 ${source}: same-name projects isolate rules, confirmed memories and MCP through revocation and cold continuation`, async (t) => {
    const { a, b, launch } = sameNameProjects(t, source);
    const left = prepare(a.cwd),
      right = prepare(b.cwd),
      shared = `shared-${mark()}`;
    const first = await launch(a, b);
    const { sessionId, threadId } = await first.send({
      type: "session.create",
    });
    assert(sessionId && threadId);
    await confirm(first, "global", "tone", shared);
    const projectId = await confirm(first, "project", "format", left.project);
    const workId = await confirm(first, "workspace", "locale", left.workspace);
    assert.equal(
      (await first.send({ type: "extension.manage", action: "enable" }))
        .extension?.state,
      "active",
    );
    const prompt = await ask(first, sessionId, `/skill review ${a.marker}`);
    for (const value of [
      ...Object.values(left),
      shared,
      "corax://review/checklist",
    ])
      assert(prompt.includes(value));
    excludes(prompt, Object.values(right));
    const original = await replay(first, sessionId);
    const initialCarrier = first.agent.carrier;
    assert.deepEqual(first.agent.calls, ["turn/start"]);
    assert.equal(first.agent.threadStarts, 1);
    assert.deepEqual(
      original.map((x) => x.scopes),
      [["global", "project", "workspace"]],
    );
    assert.equal(
      original[0]!.audit.fragments.find((f) => f.source === "skill")
        ?.provenance,
      "review:resources/read",
    );
    excludes(original, [...Object.values(left), shared, projectId, workId]);

    const second = await launch(b, a);
    const bid = (await second.send({ type: "session.create" })).sessionId;
    assert(bid);
    assert.deepEqual(
      (await second.send({ type: "memory.list" })).memories?.map(
        (x) => x.value,
      ),
      [shared],
    );
    assert.equal(
      (await second.send({ type: "memory.revoke", id: projectId })).error?.code,
      "memory_refused",
    );
    await confirm(second, "project", "format", right.project);
    await confirm(second, "workspace", "locale", right.workspace);
    const blocked = await second.send({
      type: "turn.send",
      sessionId: bid,
      text: "/skill review check",
    });
    assert.equal(blocked.error?.code, "skill_unavailable");
    assert.equal(second.agent.turnStarts, 0);
    const other = await ask(second, bid, b.marker);
    for (const value of [...Object.values(right), shared])
      assert(other.includes(value));
    excludes(other, [...Object.values(left), "checklist"]);
    assert.equal((await replay(second, bid)).length, 1);
    assert.deepEqual(second.agent.calls, ["turn/start"]);
    if (source === "corax") {
      for (const command of [
        { type: "session.open", sessionId },
        { type: "session.replay", sessionId, lastSeq: 0 },
      ] as const) {
        const denied = await second.send(command);
        assert.equal(denied.error?.code, "session_not_found");
        excludes(denied, [a.marker, ...Object.values(left)]);
      }
    }

    const changed = `revised-rule-${mark()}`;
    writeFileSync(join(a.cwd, "AGENTS.md"), changed);
    let back = await launch(a, b);
    assert.equal(
      (await back.send({ type: "session.open", sessionId })).continuation,
      source === "corax" ? "local" : "resume",
    );
    assert.deepEqual(await replay(back, sessionId), original);
    assert.deepEqual(back.agent.calls, []);
    const disabled = (
      await back.send({ type: "extension.manage", action: "disable" })
    ).extension;
    assert(disabled?.state === "disabled" && disabled.clients === 0);
    for (const id of [projectId, workId])
      assert((await back.send({ type: "memory.revoke", id })).ok);
    if (source === "corax") {
      assert.equal(back.agent.threadStarts, 0);
      assert.deepEqual(back.agent.calls, []);
      back = await launch(a, b);
      const opened = await back.send({ type: "session.open", sessionId });
      assert.equal(opened.continuation, "local");
      assert.equal(opened.threadId, threadId);
      assert.notEqual(threadId, initialCarrier);
      assert.deepEqual(await replay(back, sessionId), original);
      assert.equal(back.agent.threadStarts, 0);
      assert.deepEqual(back.agent.calls, []);
    }
    const current = await ask(back, sessionId, "follow up");
    for (const value of [changed, left.standards, shared])
      assert(current.includes(value));
    excludes(current, [
      left.rules,
      left.workspace,
      left.project,
      ...Object.values(right),
      "checklist",
    ]);
    if (source === "corax") {
      assert(current.includes(a.marker));
      assert.equal(back.agent.threadStarts, 1);
      assert.notEqual(back.agent.carrier, initialCarrier);
      assert.deepEqual(back.agent.calls, ["turn/start"]);
    } else
      assert.deepEqual(back.agent.calls, [
        "thread/list",
        "thread/read",
        "thread/resume",
        "turn/start",
      ]);
    const updated = await replay(back, sessionId);
    assert.deepEqual(updated[0], original[0]);
    assert.deepEqual(updated[1]?.scopes, ["global"]);
    assert.deepEqual(
      updated.map(
        (x) => x.audit.fragments.find((f) => f.source === "agents")?.bytes,
      ),
      [left.rules.length, changed.length],
    );
    assert(!updated[1]?.audit.fragments.some((f) => f.source === "skill"));
    if (source === "corax") {
      const audit = updated[1]!.audit;
      assert(audit.historyThroughSeq > 0);
      assert.equal(audit.bytes, Buffer.byteLength(current));
      for (const [source, provenance] of [
        ["history", "session.events"],
        ["agents", "AGENTS.md"],
        ["standards", "docs/ENGINEERING_STANDARDS.md"],
        ["memory", "memory.confirm"],
      ]) {
        const fragment = audit.fragments.find((f) => f.source === source);
        assert.equal(fragment?.provenance, provenance);
        assert.equal(fragment?.state, "included");
      }
    }
    const reopened = await launch(a, b);
    assert.deepEqual(await replay(reopened, sessionId), updated);
    assert.deepEqual(reopened.agent.calls, []);
    assert.deepEqual(
      (await reopened.send({ type: "memory.list" })).memories
        ?.filter((x) => x.state === "active")
        .map((x) => x.value),
      [shared],
    );
  });

async function transfer(
  client: Client,
  sessionId: string,
  marker: string,
  prompts: string[],
  reply: string,
) {
  const { send } = client;
  const target = await addTarget(client);
  const preview = (await send({ type: "agent.handoff", sessionId, target }))
    .handoff;
  assert(preview && preview.summary.includes(marker));
  assert.equal(prompts.length, 0);
  const done = waitForMessage(
    client.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  const accepted = await send({
    type: "turn.send",
    sessionId,
    main: target,
    text: "check",
    handoff: preview.digest,
  });
  assert(accepted.ok, accepted.error?.code);
  await done;
  assert.equal(prompts.length, 1);
  assert(prompts[0]!.includes(marker));
  const back = (
    await send({ type: "agent.handoff", sessionId, target: "codex" })
  ).handoff;
  assert(back && back.summary.includes(reply));
  const { turnId } = await send({
    type: "turn.send",
    sessionId,
    main: "codex",
    text: "finish",
    handoff: back.digest,
  });
  assert(turnId);
  client.agent.finish(turnId);
  const last = client.agent.prompts.at(-1)!;
  assert(last.includes(reply));
  const audits = await replay(client, sessionId);
  assert.deepEqual(
    audits.map((x) => x.scopes),
    [["workspace"], undefined, undefined],
  );
  assert.deepEqual(
    audits.map((x) => x.audit.historyThroughSeq),
    [0, preview.throughSeq, back.throughSeq],
  );
  return [preview, back, prompts, last];
}

for (const source of ["native", "corax"] as const)
  test(`F1 ${source}: both directions of a confirmed handoff exclude workspace rules and memory across same-name projects`, async (t) => {
    const { a, b, launch } = sameNameProjects(t, source);
    const left = prepare(a.cwd),
      right = prepare(b.cwd);
    const answers = [`reply-${mark()}`, `reply-${mark()}`];
    for (const [own, other, local, reply, foreign] of [
      [a, b, left, answers[0]!, answers[1]!],
      [b, a, right, answers[1]!, answers[0]!],
    ] as const) {
      const prompts: string[] = [];
      const client = await launch(own, other, textOnly(prompts, reply));
      const { sessionId } = await client.send({ type: "session.create" });
      assert(sessionId);
      await confirm(client, "workspace", "tone", local.workspace);
      const input = await ask(client, sessionId, own.marker);
      assert(input.includes(local.rules) && input.includes(local.workspace));
      const material = await transfer(
        client,
        sessionId,
        own.marker,
        prompts,
        reply,
      );
      excludes(material, [
        ...Object.values(left),
        ...Object.values(right),
        foreign,
        other.marker,
      ]);
      assert.equal(client.agent.threadStarts, source === "corax" ? 2 : 1);
      assert.deepEqual(client.agent.calls, ["turn/start", "turn/start"]);
      assert.equal(client.agent.turnStarts, 2);
    }
  });

test("skill-only context records the packaged source across cold replay and project switches", async (t) => {
  const { a, b, launch } = sameNameProjects(t, "corax");
  const first = await launch(a, b);
  const { sessionId } = await first.send({ type: "session.create" });
  assert(sessionId);
  const configure = await first.send({
    type: "extension.manage",
    action: "enable-skill",
  });
  assert.deepEqual(configure.extension?.controls, { skill: true, mcp: false });
  const prompt = await ask(first, sessionId, "/skill review source");
  assert(prompt.includes("review:builtin"));
  assert(!prompt.includes("corax://review/checklist"));
  const other = await launch(b, a);
  assert.equal(
    (await other.send({ type: "extension.manage", action: "status" })).extension
      ?.state,
    "absent",
  );
  const last = await launch(a, b);
  assert((await last.send({ type: "session.open", sessionId })).ok);
  assert.equal(
    (await last.send({ type: "extension.manage", action: "enable-mcp" }))
      .extension?.controls?.skill,
    true,
  );
  await ask(last, sessionId, "/skill review source again");
  const status = { type: "session.status", sessionId } as const;
  const connected = await last.send(status);
  assert.equal(connected.runtime?.mcpSessions, 1);
  assert.equal(connected.runtime?.reclaim, "deferred");
  const second = await last.send({ type: "session.create" });
  assert.equal(
    (await last.send({ ...status, sessionId: second.sessionId! })).runtime
      ?.mcpSessions,
    0,
  );
  await last.send({ type: "extension.manage", action: "disable-mcp" });
  const released = await last.send(status);
  assert.equal(released.runtime?.mcpSessions, 0);
  assert.equal(released.runtime?.reclaim, "ready");
  const turns = await replay(last, sessionId);
  assert.deepEqual(
    turns.map(
      (turn) =>
        turn.audit.fragments.find((item) => item.source === "skill")
          ?.provenance,
    ),
    ["review:builtin", "review:resources/read"],
  );
});
