import { referencePrompt } from "../src/context/turn-input.js";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  contextBudget,
  defaultPolicy,
  isContextAudit,
  MAX_COMMAND_TEXT_BYTES,
} from "@corax/protocol";
import { setup, write } from "./fixtures/executor-choice.js";
import { sendCommand } from "./fixtures/runner-server.js";

for (const [mode, prefix, role] of [
  ["manual", "Independently verify ", "native"],
  ["suggest", "Independently verify ", "main"],
  ["auto", "Independently verify ", "main"],
  ["manual", "/corax orchestrate ", "main"],
  ["suggest", "@codex ", "codex"],
] as const) {
  test(`full context: ${mode} ${prefix.trim()} respects the admitted route`, async (t) => {
    const { f, port, sessionId, store, calls, propose } = await setup(t);
    const policy = {
      ...defaultPolicy,
      mode,
      participation: "selfFirst" as const,
      report: "manual" as const,
    };
    assert((await sendCommand(f, "route", { type: "policy.set", policy })).ok);
    mkdirSync(join(f.workspace, "docs"));
    for (const name of ["AGENTS.md", "docs/ENGINEERING_STANDARDS.md"])
      writeFileSync(join(f.workspace, name), "\t".repeat(12 * 1024));
    const sent: string[] = [];
    const start = port.startTurn.bind(port);
    port.startTurn = async (
      thread,
      prompt,
      selection,
      nativeMode,
      references,
    ) => {
      sent.push(referencePrompt(prompt, references ?? {}));
      return start(thread, prompt, selection, nativeMode, references);
    };
    const text = prefix.padEnd(MAX_COMMAND_TEXT_BYTES, "x");
    const step = {
      ...write,
      executorProfileId: role === "native" ? "codex" : role,
    };
    const revision = await propose(text, [step]);
    assert.equal(sent.length, 1);
    assert(sent[0].endsWith(text));
    const events = store.listEvents(sessionId, 0).events;
    const audit = events.find((e) => e.type === "turn.starting")?.payload
      .context;
    assert(isContextAudit(audit));
    assert.equal(audit.bytes, Buffer.byteLength(sent[0]));
    assert(audit.bytes <= contextBudget);
    assert.equal(
      audit.fragments.find((a) => a.source === "standards")?.truncated,
      true,
    );
    if (role === "native") {
      assert(!revision && !sent[0].includes("Profiles:"));
      assert(contextBudget - audit.bytes < 2);
    } else {
      assert.deepEqual(revision?.draft.steps, [step]);
      const example = JSON.parse(sent[0].split("\n")[1]);
      assert.equal(example.steps[0].executorProfileId, role);
      assert.equal(example.steps[0].retryPolicy.maxRetries, 0);
    }
    assert(!events.some((e) => ["plan.reviewed", "run.fact"].includes(e.type)));
    assert.deepEqual(calls, []);
    assert.deepEqual(readdirSync(f.workspace).sort(), [
      ".corax",
      "AGENTS.md",
      "docs",
    ]);
  });
}
