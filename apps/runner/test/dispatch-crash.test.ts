import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  linkSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isRunFact,
  isCoraxCommandResultEnvelope,
  isCoraxCommand,
  runEnded,
  type CoraxEvent,
  type InspectRequest,
} from "@corax/protocol";
import { runToFault } from "./fixtures/run-to-fault.js";
import { crashFixtureVault } from "./fixtures/crash-provider.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import {
  sendCommand,
  startFixture,
  type Fixture,
} from "./fixtures/runner-server.js";

const faults = [
  ["pre-dispatch", 0, "started", null, null],
  ["committed", 0, "dispatch", null, null],
  ["sent", 1, "dispatch", null, null],
  ["provider-post", 1, "bound", null, null],
  ["pre-intent", 1, "bound", null, null],
  ["intent", 1, "intent", null, "missing"],
  ["partial", 1, "intent", "approved", "differs"],
  ["written", 1, "intent", "approved payload", "matches"],
  ["receipt", 1, "created", "approved payload", null],
  ["stopping", 1, "stopping", null, null],
] as const;
async function observe(f: Fixture, request: InspectRequest, id: string) {
  const result = await sendCommand(f, id, request);
  assert(isCoraxCommandResultEnvelope(result));
  if (!result.ok) return result.error?.code;
  assert.equal(result.sessionId, request.sessionId);
  assert(result.inspection);
  assert.equal(result.inspection.index, request.index);
  assert.equal(result.inspection.hash, request.hash);
  assert.equal(result.inspection.runId, request.runId);
  assert(!JSON.stringify(result).includes("approved"));
  return result.inspection.state;
}
for (const [stage, calls, last, contents, expected] of faults) {
  test(`runner crash: ${stage} preserves the commit boundary through two server restarts`, async (t) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-dispatch-")));
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    t.after(() => rmSync(root, { recursive: true, force: true }));
    await runToFault(root, workspace, stage, calls);
    const output = join(workspace, "result.txt");
    function disk() {
      assert.deepEqual(readdirSync(workspace), [
        ...(stage === "written" ? [] : [".corax"]),
        ...(contents === null ? [] : ["result.txt"]),
      ]);
      if (contents === null) return;
      assert.equal(readFileSync(output, "utf8"), contents);
      const { dev, ino, mtimeNs } = statSync(output, { bigint: true });
      return { dev, ino, mtimeNs };
    }
    const prior = disk();
    let previous: CoraxEvent[] | undefined;
    let repeatedProviderPosts = 0;
    for (let i = 0; i < 2; i++) {
      let db!: SqliteStore;
      const f = await startFixture(
        root,
        workspace,
        `dev-restart-${i}`,
        (s) => {
          db = s;
        },
        stage === "provider-post"
          ? (history) =>
              new LegacyApiProviders(
                history,
                crashFixtureVault(root),
                async (url, init) => {
                  if (new URL(String(url)).pathname.endsWith("/models"))
                    return Response.json({
                      data: [{ id: "planner" }, { id: "worker" }],
                    });
                  repeatedProviderPosts++;
                  const body = JSON.parse(String(init?.body));
                  return Response.json({
                    model: body.model,
                    choices: [
                      {
                        finish_reason: "stop",
                        message: {
                          content: JSON.stringify({
                            summary: "unexpected replay",
                            files: [
                              { path: "result.txt", text: "approved payload" },
                            ],
                          }),
                        },
                      },
                    ],
                  });
                },
              )
          : undefined,
        undefined,
        stage === "written" ? "external" : "project",
      );
      try {
        let generated = 0;
        f.codex.generateCandidate = async () => {
          generated++;
          throw Error("unexpected_dispatch");
        };
        const sessions = db.listSessions(workspace);
        assert.equal(sessions.length, 1);
        const { id: sessionId, threadId } = sessions[0];
        const events = db.listEvents(sessionId, 0).events;
        if (previous) assert.deepEqual(events, previous);
        previous = events;
        const facts = events
          .filter((e) => e.type === "run.fact")
          .map((e) => e.payload)
          .filter(isRunFact);
        assert.equal(facts.at(-2)?.state, last);
        assert.equal(facts.at(-1)?.state, "interrupted");
        assert.equal(facts.filter(runEnded).length, 1);
        if (stage === "provider-post") {
          const bindings = facts.filter((fact) => fact.state === "bound");
          assert.equal(bindings.length, 1);
          assert.equal(typeof bindings[0].callId, "string");
        }
        assert.equal(
          facts.filter((x) => x.state === "dispatch").length,
          stage === "pre-dispatch" ? 0 : 1,
        );
        assert(
          !facts.some((x) => x.state === "retry" || x.state === "succeeded"),
        );
        const { runId, hash, revisionId } = facts[0];
        const graph = db.workflow(sessionId, runId);
        assert.deepEqual(
          events
            .filter((e) => e.type === "workflow.graph")
            .map((e) => e.payload),
          [graph],
        );
        assert.equal(graph.status, "interrupted");
        assert.deepEqual(
          graph.artifacts.map((a) => a.action),
          expected ? ["unconfirmed"] : stage === "receipt" ? ["created"] : [],
        );
        const command = {
          type: "workflow.inspect",
          sessionId,
          runId,
          hash,
          index: graph.artifacts[0]?.index ?? 1,
        } as const;
        assert.equal(
          await observe(f, command, "observe"),
          expected ?? "evidence_stale",
        );
        assert(
          !(
            await sendCommand(f, "restart", {
              type: "run.start",
              sessionId,
              revisionId,
              hash,
            })
          ).ok,
        );
        if (stage === "provider-post") assert.equal(repeatedProviderPosts, 0);
        f.codex.emitNotification("turn/completed", {
          threadId: "child",
          turn: { id: "work", status: "completed" },
        });
        const replay = await sendCommand(f, "replay", {
          type: "session.replay",
          sessionId,
          lastSeq: 0,
        });
        assert(isCoraxCommandResultEnvelope(replay));
        assert.deepEqual(replay.events, JSON.parse(JSON.stringify(events)));
        assert.equal(f.codex.turnStarts + generated, 0);
        assert.deepEqual(disk(), prior);
        assert.equal(db.listSessions(workspace)[0].threadId, threadId);
        if (stage === "written" && i === 1) {
          assert(!isCoraxCommand({ ...command, file: "other.txt" }));
          assert.equal(
            await observe(f, { ...command, hash: "0".repeat(64) }, "wrong"),
            "evidence_stale",
          );
          assert.equal(
            await observe(f, { ...command, index: 1 }, "index"),
            "evidence_stale",
          );
          assert.equal(
            await observe(f, { ...command, sessionId: "other" }, "other"),
            "report_failed",
          );
          assert.equal(
            await observe(f, { ...command, index: 1 }, "observe"),
            "request_id_conflict",
          );
          assert(!isCoraxCommand({ ...command, index: 4097 }));
          assert(
            !isCoraxCommandResultEnvelope({
              kind: "result",
              version: 1,
              ok: true,
              sessionId,
              requestId: "malformed",
              inspection: {
                runId,
                hash,
                index: command.index,
                observedAt: new Date().toISOString(),
                state: "created",
              },
            }),
          );
          linkSync(output, join(root, "alias"));
          assert.equal(await observe(f, command, "observe"), "matches");
          assert.equal(await observe(f, command, "alias"), "unavailable");
          renameSync(workspace, join(root, "original"));
          mkdirSync(workspace);
          writeFileSync(output, "approved payload");
          assert.equal(await observe(f, command, "replaced"), "evidence_stale");
        }
        assert.equal(db.latestSequence(), events.at(-1)?.seq);
      } finally {
        f.socket.close();
        await f.stopRunner();
      }
    }
  });
}
