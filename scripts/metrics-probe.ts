import { providerProbeConfiguration } from "./fixtures/provider-probe-env.js";
import { matchesSpawnSource } from "../apps/runner/src/codex/child-lineage.js";
import {
  completionResult,
  ProviderFailure,
} from "../apps/runner/src/providers/compatible.js";
import assert from "node:assert/strict";
import {
  record,
  isObservation,
  providerUrl,
  isRemoteModel,
  isApiKey,
} from "@corax/protocol";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";
import { decodeUsage } from "../apps/runner/src/server/agent-observer.js";
import type { CodexNotification } from "../apps/runner/src/codex/app-server.js";

const scenarios = [
  "Without using tools, repeat the word BLUE 180 times separated by single spaces. Nothing else.",
  "Run two sequential read-only shell commands: first pwd, then date +%Y. Do not read any files or delegate. Reply only DONE.",
  "Use the native subagent tool to spawn exactly two parallel read-only agents, each to reply only OK, without files, tools or delegation. Wait for both. Do not use other tools. Reply only DONE.",
];
async function native() {
  await withDelegationRunner(async ({ command, wait, events }, codex) => {
    const { sessionId, threadId } = await command({ type: "session.create" });
    assert(sessionId && threadId);
    for (const [index, text] of scenarios.entries()) {
      const start = performance.now();
      const samples: object[] = [];
      let linkedStarts = 0,
        collaborationCalls = 0;
      const nativeTotals: number[] = [];
      let segments = 0,
        tools = 0,
        first = -1,
        last = -1;
      const observe = ({ method, params: p }: CodexNotification) => {
        const ms = Math.round(performance.now() - start);
        if (method === "thread/tokenUsage/updated" && samples.length < 64) {
          const usage = decodeUsage(p.tokenUsage);
          samples.push({ ms, main: p.threadId === threadId, usage });
          if (
            p.threadId === threadId &&
            usage &&
            usage.total > (nativeTotals.at(-1) ?? -1)
          )
            nativeTotals.push(usage.total);
        }
        if (
          method === "thread/started" &&
          record(p.thread) &&
          matchesSpawnSource(p.thread.source, threadId)
        )
          linkedStarts++;
        if (p.threadId !== threadId) return;
        if (
          method === "item/completed" &&
          record(p.item) &&
          p.item.type === "collabAgentToolCall"
        )
          collaborationCalls++;
        if (method === "item/agentMessage/delta") {
          segments++;
          if (first < 0) first = ms;
          last = ms;
        }
        if (
          method === "item/completed" &&
          record(p.item) &&
          p.item.type === "commandExecution"
        )
          tools++;
      };
      codex.on("notification", observe);
      try {
        const { turnId } = await command({
          type: "turn.send",
          sessionId,
          text,
        });
        assert(turnId);
        const terminal = () =>
          events.find(
            (e) =>
              e.turnId === turnId &&
              ["turn.completed", "turn.failed", "turn.interrupted"].includes(
                e.type,
              ),
          );
        await wait(() => !!terminal(), 110000);
        const observations = events
          .filter((e) => e.turnId === turnId && e.type === "agent.observed")
          .map((e) => e.payload)
          .filter(isObservation);
        const children = new Set(
          observations.flatMap((o) =>
            o.kind === "child" ? [o.nativeThread] : [],
          ),
        );
        console.log(
          JSON.stringify({
            index,
            segments,
            first,
            last,
            tools,
            children: children.size,
            linkedStarts,
            collaborationCalls,
            samples,
            recorded: observations.filter((o) => o.kind === "usage").length,
            status: terminal()?.type,
          }),
        );
        assert(terminal()?.type === "turn.completed");
        const recorded: number[] = observations.flatMap((o): number[] =>
          o.kind === "usage" && o.nativeThread === threadId
            ? [o.usage.total]
            : [],
        );
        assert(nativeTotals.length > 0);
        assert.deepEqual([...new Set(recorded)], nativeTotals);
      } finally {
        codex.off("notification", observe);
      }
    }
  });
}
if (process.argv[2] === "--native") await native();
async function live() {
  const settings = providerProbeConfiguration(true);
  for (const id of [1, 2]) {
    const url = providerUrl(settings[`api${id}`]);
    const key = settings[`key${id}`],
      model = settings[`model${id}`];
    assert(
      url?.startsWith("https://") && isApiKey(key) && isRemoteModel(model),
    );
    const base = new URL(url!).pathname === "/" ? `${url}/v1` : url!;
    const start = performance.now();
    const ms = () => Math.round(performance.now() - start);
    let first = -1,
      last = -1,
      segments = 0;
    const samples: object[] = [];
    try {
      const result = await completionResult(
        base,
        key,
        model,
        scenarios[0],
        new AbortController().signal,
        fetch,
        (_, sample) => {
          if (first < 0) first = ms();
          last = ms();
          segments++;
          if (sample?.usage && samples.length < 64)
            samples.push({ ms: last, usage: sample.usage });
        },
      );
      console.log(
        JSON.stringify({
          id,
          first,
          last,
          segments,
          samples,
          end: ms(),
          final: result.responses[0].usage,
        }),
      );
    } catch (e) {
      console.log(
        JSON.stringify({
          id,
          status:
            e instanceof ProviderFailure ? e.message : "network_or_timeout",
          ms: ms(),
        }),
      );
      process.exitCode = 1;
    }
  }
}
if (process.argv[2] === "--live") await live();
