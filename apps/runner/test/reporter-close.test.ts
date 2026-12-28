import assert from "node:assert/strict";
import test from "node:test";
import {
  openFixture,
  FakeCodex,
  startFixture,
  sendCommand,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { approvedCheck } from "./fixtures/approved-check.js";
for (const close of ["session", "runner"] as const)
  for (const cooperative of [true, false])
    test(
      `closing the ${close} with a ${cooperative ? "cooperative" : "stalled"} reporter preserves one unavailable result across two restarts`,
      { timeout: 10000 },
      async (t) => {
        let store!: SqliteStore;
        const capture = (s: SqliteStore) => {
          store = s;
        };
        const f = await openFixture(capture);
        t.after(() => f.close());
        const scope = await approvedCheck(f, store, "workflow");
        const { sessionId } = scope;
        let calls = 0,
          cancelled = 0;
        let release!: () => void;
        const response = new Promise<void>((resolve) => {
          release = resolve;
        });
        let notifyStarted!: () => void;
        const started = new Promise<void>((resolve) => {
          notifyStarted = resolve;
        });
        f.codex.generateCandidate = async (_, __, signal) => {
          calls++;
          signal.addEventListener(
            "abort",
            () => {
              cancelled++;
              if (cooperative) release();
            },
            { once: true },
          );
          notifyStarted();
          await response;
          return JSON.stringify({
            result: "evidence_only",
            summary: "late opinion",
          });
        };
        assert(
          (await sendCommand(f, "run", { ...scope, type: "run.start" })).ok,
        );
        await started;
        const events = () => store.listEvents(sessionId, 0).events;
        const saved = events().filter(
          (e) => e.type === "workflow.graph" || e.type === "diagram.created",
        );
        assert.deepEqual(
          saved.map((e) => e.type),
          ["workflow.graph", "diagram.created"],
        );
        let forced = false;
        const guard = setTimeout(() => {
          forced = true;
          release();
        }, 1500);
        try {
          if (close === "session")
            assert(
              (
                await sendCommand(f, "close", {
                  type: "session.close",
                  sessionId,
                })
              ).ok,
            );
          await f.stopRunner();
          assert.equal(cancelled, 1);
          assert(!forced, "local close waited for the upstream response");
        } finally {
          clearTimeout(guard);
          release();
        }
        for (const i of [1, 2]) {
          const codex = new FakeCodex();
          codex.generateCandidate = async () => {
            calls++;
            throw new Error("unexpected_restart");
          };
          const reopened = await startFixture(
            f.projectRoot,
            f.workspace,
            `dev-report-reopen-${i}`,
            capture,
            undefined,
            codex,
          );
          try {
            assert(
              (
                await sendCommand(reopened, "replay", {
                  type: "session.replay",
                  sessionId,
                  lastSeq: 0,
                })
              ).ok,
            );
            const log = events();
            assert.deepEqual(
              log.filter(
                (e) =>
                  e.type === "workflow.graph" || e.type === "diagram.created",
              ),
              saved,
            );
            assert.deepEqual(
              log
                .filter((e) => e.type === "workflow.assessed")
                .map((e) => e.payload),
              [
                {
                  runId: saved[0].payload.runId,
                  revisionId: scope.revisionId,
                  hash: scope.hash,
                  model: "mock",
                  result: "unavailable",
                  summary: null,
                },
              ],
            );
            assert(!JSON.stringify(log).includes("late opinion"));
            assert.equal(reopened.codex.turnStarts, 0);
            assert.equal(calls, 1);
          } finally {
            await reopened.stopRunner();
          }
        }
      },
    );
