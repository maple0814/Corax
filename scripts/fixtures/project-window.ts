import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  type DevInstance,
  updateAsset,
} from "../../apps/runner/src/isolation/manifest.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { returnedDatabase } from "./project-probe.js";

export function projectWindow(receipt: { instance: DevInstance }) {
  return {
    stage(stage: string) {
      // The outer owner pins A's file while the first Runner is still live.
      if (stage !== "first") return;
      const { manifest } = receipt.instance;
      const assetId = `${manifest.instanceId}:workspace`;
      const asset = manifest.assets.find((item) => item.assetId === assetId);
      if (!asset?.expectedIdentity) throw new Error("invalid_project_asset");
      receipt.instance = updateAsset(receipt.instance, assetId, {
        expectedIdentity: {
          ...asset.expectedIdentity,
          database: returnedDatabase(manifest.workspace),
        },
      });
    },
  };
}

// Run only for the two newly registered projects after every process has exited.
export function verifyProjectHistory(workspace: string, project: "A" | "B") {
  returnedDatabase(workspace);
  const db = new DatabaseSync(workspaceDatabasePath(workspace), {
    readOnly: true,
  });
  try {
    const value = (query: string) =>
      Object.values(db.prepare(query).get() ?? {})[0];
    const count = (table: string) => value(`SELECT count(*) FROM ${table}`);
    const first = project === "A";
    const groups = first ? 6 : 1;
    const turns = first ? 10 : 1;
    const carriers = first ? 8 : 1;
    assert.equal(value("PRAGMA quick_check"), "ok");
    assert.equal(count("conversation"), groups);
    assert.equal(count("thread"), groups);
    assert.equal(count("approval"), 0);
    assert.equal(count("turn"), turns);
    assert.equal(count("turn WHERE status='completed'"), first ? 9 : 1);
    assert.equal(count("turn WHERE status='interrupted'"), first ? 1 : 0);
    assert.equal(count("agent_binding"), carriers);
    assert.equal(
      value(
        "SELECT count(DISTINCT native_id) FROM agent_binding WHERE persistence='persistent'",
      ),
      carriers,
    );
    assert.equal(count("event WHERE type='message.created'"), turns);
    assert.equal(count("event WHERE type='session.started'"), groups);
    assert.equal(count("event WHERE type='agent.observed'"), first ? 6 : 0);
    const histories = db
      .prepare(
        `SELECT c.conversation_id,
         (SELECT group_concat(turn_id, ',' ORDER BY seq) FROM event
          WHERE session_id=c.conversation_id AND type='turn.started') AS turns,
         (SELECT group_concat(native_id, ',' ORDER BY generation) FROM agent_binding
          WHERE conversation_id=c.conversation_id) AS carriers
         FROM conversation c ORDER BY updated_at DESC, conversation_id DESC`,
      )
      .all();
    assert.deepEqual(
      histories.map((row) => [row.turns, row.carriers]),
      first
        ? [
            [
              "a-one,a-two,a-three,a-four,a-five",
              "project-a,project-a-return,project-a-back",
            ],
            ...[5, 4, 3, 2, 1].map((n) => [`side-${n}`, `project-side-${n}`]),
          ]
        : [["b-one", "project-b"]],
    );
    if (first) {
      const models = db
        .prepare(
          `SELECT turn_id, json_extract(payload_json,'$.model') AS model
        FROM event WHERE type='turn.started' AND turn_id IN ('a-one','a-four','a-five') ORDER BY seq`,
        )
        .all();
      assert.deepEqual(
        models.map((row) => [row.turn_id, row.model]),
        [
          ["a-one", "fixture"],
          ["a-four", "fixture-next"],
          ["a-five", "fixture"],
        ],
      );
      const observations = db
        .prepare(
          `SELECT turn_id, json_extract(payload_json,'$.nativeTurn') AS child,
          COALESCE(json_extract(payload_json,'$.status'),json_extract(payload_json,'$.usage.input')) AS observed
          FROM event WHERE type='agent.observed' ORDER BY seq`,
        )
        .all();
      assert.deepEqual(
        observations.map((row) => [row.turn_id, row.child, row.observed]),
        [
          ["a-three", "old-task", "running"],
          ["a-three", "old-task", 17],
          ["a-three", "old-task", "completed"],
          ["a-four", "new-task", "running"],
          ["a-four", "new-task", 63],
          ["a-four", "new-task", "completed"],
        ],
      );
    }
    assert.equal(count("event WHERE instr(payload_json,'未发送')>0"), 0);
    for (const name of ["A", "B"]) {
      assert.equal(
        count(`event WHERE instr(payload_json,'CORAX_PROJECT_${name}_')>0`),
        project === name ? 1 : 0,
      );
    }
    console.log("projects verified", {
      project,
      groups,
      turns,
      carriers,
      events: count("event"),
    });
  } finally {
    db.close();
  }
}
