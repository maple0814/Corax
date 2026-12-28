import assert from "node:assert/strict";
import {
  interventionProposal,
  interventionQuestion,
  pairedApi,
} from "./paired-api.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { DatabaseSync } from "node:sqlite";
import { decodeEventRow } from "../../apps/runner/src/persistence/event-row.js";
import { defaultPolicy } from "@corax/protocol";

function waitAbort(signal: AbortSignal | undefined) {
  return new Promise<never>((_, reject) => {
    if (!signal) return reject(new Error("missing_abort_signal"));
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
}

function read(workspace: string) {
  const db = new DatabaseSync(workspaceDatabasePath(workspace), {
    readOnly: true,
  });
  try {
    const rows = db.prepare("SELECT * FROM event ORDER BY seq").all();
    return rows.map((row, i) => decodeEventRow(row, i));
  } finally {
    db.close();
  }
}

export function retryBarrier() {
  let guardFirstStarted = false;
  let guardSecondStarted: (() => void) | undefined;
  const guardSecond = new Promise<void>((resolve) => {
    guardSecondStarted = resolve;
  });
  return async (i: number, signal?: AbortSignal, attempt?: number) => {
    if (i === 1 && attempt === 1) {
      guardFirstStarted = true;
      await waitAbort(signal);
    } else if (i === 1 && attempt === 2) {
      assert(guardFirstStarted);
      guardSecondStarted?.();
    } else if (i === 2 && attempt === 1) {
      await guardSecond;
    } else throw Error("unexpected_intervention_call");
  };
}

export async function pairedIntervention(workspace: string) {
  const api = pairedApi(false, false, retryBarrier(), {
    retryable: true,
    proposal: interventionProposal,
    question: interventionQuestion,
    results: [
      { summary: "ALPHA", files: [] },
      { summary: "BETA", files: [] },
    ],
  });
  const history = workspaceDatabasePath(workspace);
  const providers = api.create(history);
  try {
    const { executor } = await api.register(providers);
    const result = await providers.command(
      {
        type: "provider.manage",
        action: "roles",
        plan: "",
        exec: executor,
      },
      (id) => !!providers.resolve(id),
    );
    assert(result.ok);
    providers.policy({
      ...defaultPolicy,
      mode: "manual",
      participation: "coordinate",
      parallel: 2,
      report: "manual",
    });
    return {
      providers,
      clear: api.clear,
      verify() {
        assert.deepEqual(api.counts(), {
          catalogs: 2,
          planner: 1,
          first: 2,
          second: 1,
        });
        const events = read(workspace);
        const facts = events.filter((event) => event.type === "run.fact");
        assert.equal(facts.length, 12);
        assert.deepEqual(
          facts
            .filter((event) => event.payload.stepId === "guard")
            .map((event) => event.payload.state),
          [
            "dispatch",
            "bound",
            "stopping",
            "retry",
            "dispatch",
            "bound",
            "succeeded",
          ],
        );
        assert.deepEqual(
          facts
            .filter((event) => event.payload.stepId === "notify")
            .map((event) => event.payload.state),
          ["dispatch", "bound", "succeeded"],
        );
        const bound = facts.filter((event) => event.payload.state === "bound");
        assert.equal(
          new Set(bound.map((event) => event.payload.callId)).size,
          3,
        );
        assert.equal(
          events.filter((event) => event.type === "workflow.graph").length,
          1,
        );
        assert.equal(
          events.filter((event) => event.type === "workflow.assessed").length,
          0,
        );
        console.log("CORAX_PAIRED_RPC paired-intervention");
      },
    };
  } catch (error) {
    providers.close();
    api.clear();
    throw error;
  }
}
