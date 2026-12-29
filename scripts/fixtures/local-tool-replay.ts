import { supportsAdditionalContext } from "../../apps/runner/src/codex/additional-context.js";
import { referencePrompt } from "../../apps/runner/src/context/turn-input.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { record, type CoraxEvent } from "@corax/protocol";
import {
  prefix as referencePrefix,
  separator,
} from "../../apps/runner/src/security/history-visibility.js";
import { SessionStream } from "../../apps/desktop-ui/src/runner/session-stream.js";
import type {
  CodexAppServer,
  CodexNotification,
  CodexRequestMethod,
} from "../../apps/runner/src/codex/app-server.js";
import type { Probe, Reconnect } from "./delegation-runner.js";

const local = { historySource: "corax" } as const;
const action = "sleep 2";
const text =
  "Run exactly one read-only shell command: sleep 2. Do not read or change files. Do not use any other tools. Once the command exits, reply only DONE.";
const expectedInput =
  referencePrefix +
  JSON.stringify({ workspace: "workspace" }) +
  separator +
  text;
const commandMatches = (raw: unknown) =>
  typeof raw === "string" &&
  (raw === action || /^\/bin\/(?:zsh|bash|sh) -l?c 'sleep 2'$/.test(raw));

function observe(codex: CodexAppServer) {
  let invalid = false;
  const reject = () => {
    invalid = true;
  };
  let carrier: string | undefined,
    turn: string | undefined,
    item: string | undefined;
  let completed = false,
    terminal = false,
    input = false;
  const calls: string[] = [];
  function rpc({ method }: CodexRequestMethod) {
    if (method === "model/list") return;
    if (method !== ["thread/start", "turn/start"][calls.length]) {
      reject();
      throw new Error("unexpected_rpc");
    }
    calls.push(method);
  }
  function notification({ method, params: p }: CodexNotification) {
    if (method === "turn/started") {
      if (
        turn ||
        typeof p.threadId !== "string" ||
        !record(p.turn) ||
        typeof p.turn.id !== "string"
      )
        return reject();
      carrier = p.threadId;
      turn = p.turn.id;
    } else if (method === "turn/completed") {
      if (
        !completed ||
        terminal ||
        !turn ||
        p.threadId !== carrier ||
        !record(p.turn) ||
        p.turn.id !== turn ||
        p.turn.status !== "completed"
      )
        return reject();
      if (
        p.turn.items !== undefined &&
        (!Array.isArray(p.turn.items) ||
          !p.turn.items.every(
            (i) =>
              record(i) &&
              (i.type === "userMessage" ||
                i.type === "agentMessage" ||
                i.type === "reasoning" ||
                (i.type === "commandExecution" &&
                  i.id === item &&
                  commandMatches(i.command))),
          ))
      )
        return reject();
      terminal = true;
    } else if (method === "item/started" || method === "item/completed") {
      const raw = p.item;
      if (
        !turn ||
        terminal ||
        p.threadId !== carrier ||
        p.turnId !== turn ||
        !record(raw)
      )
        return reject();
      if (raw.type === "userMessage") {
        if (method === "item/started") {
          if (
            input ||
            !Array.isArray(raw.content) ||
            raw.content.length !== 1 ||
            !record(raw.content[0]) ||
            raw.content[0].type !== "text" ||
            typeof raw.content[0].text !== "string" ||
            raw.content[0].text !==
              (supportsAdditionalContext(codex.identity?.version)
                ? text
                : expectedInput)
          )
            return reject();
          input = true;
        }
        return;
      }
      if (raw.type === "agentMessage" || raw.type === "reasoning") return;
      if (
        raw.type !== "commandExecution" ||
        !input ||
        !commandMatches(raw.command) ||
        typeof raw.id !== "string" ||
        !raw.id
      )
        return reject();
      if (method === "item/started") {
        if (item || raw.status !== "inProgress") return reject();
        item = raw.id;
      } else {
        if (
          raw.id !== item ||
          completed ||
          raw.status !== "completed" ||
          raw.exitCode !== 0
        )
          return reject();
        completed = true;
      }
    }
  }
  codex.on("requestMethod", rpc);
  codex.on("notification", notification);
  codex.on("request", reject);
  return {
    snapshot: () => ({
      invalid,
      carrier,
      turn,
      item,
      completed,
      terminal,
      calls,
    }),
    close() {
      codex.off("requestMethod", rpc);
      codex.off("notification", notification);
      codex.off("request", reject);
    },
  };
}

async function verifyPages(
  probe: Probe,
  sessionId: string,
  threadId: string,
  prefix: CoraxEvent[],
) {
  const replay = (lastSeq: number) =>
    ({ type: "session.replay", ...local, sessionId, lastSeq }) as const;
  const bad = await probe.command(
    replay(Number.MAX_SAFE_INTEGER),
    "event_replay_incomplete",
  );
  assert(!bad.events);
  const full = await probe.command(replay(0));
  assert(
    full.replayComplete &&
      full.events &&
      full.events.length > prefix.length + 1,
  );
  const all = full.events;
  assert.deepEqual(all.slice(0, prefix.length), prefix);
  const cursor = prefix.at(-1)!.seq;
  const recovered = [...prefix];
  const reads: number[] = [];
  let failed = false;
  const stream = new SessionStream(
    sessionId,
    threadId,
    cursor,
    async (_, seq) => {
      reads.push(seq);
      return probe.command(replay(seq));
    },
    (e) => recovered.push(e),
    () => {
      failed = true;
    },
  );
  try {
    // Drop the entire middle, then overlap the pending terminal and the persisted page.
    stream.receive(all.at(-1)!);
    stream.receive(all.at(-1)!);
    await probe.wait(() => failed || recovered.length === all.length, 5000);
    for (const e of all) stream.receive(e);
    assert(!failed);
    assert.deepEqual(reads, [cursor]);
    assert.deepEqual(recovered, all);
    return recovered;
  } finally {
    stream.dispose();
  }
}

export function verifyToolEvents(
  events: CoraxEvent[],
  cursor: number,
  turnId: string,
  item: string,
  carrier: string,
) {
  const tools = events.filter((e) => e.type === "activity.updated");
  assert.deepEqual(
    tools.map((e) => [e.turnId, e.itemId, e.payload.kind, e.payload.status]),
    [
      [turnId, item, "command", "running"],
      [turnId, item, "command", "completed"],
    ],
  );
  assert.equal(tools[1].payload.exitCode, 0);
  assert(tools[0].seq <= cursor && tools[1].seq > cursor);
  assert.equal(events.filter((e) => e.type === "message.created").length, 1);
  const starts = events.filter((e) => e.type === "turn.started");
  assert.deepEqual(
    starts.map((e) => [e.turnId, e.payload.nativeThread]),
    [[turnId, carrier]],
  );
  assert.deepEqual(
    events
      .filter((e) =>
        ["turn.completed", "turn.failed", "turn.interrupted"].includes(e.type),
      )
      .map((e) => [e.turnId, e.type]),
    [[turnId, "turn.completed"]],
  );
  assert(!events.some((e) => e.type.startsWith("approval.")));
  // Codex can emit a separate progress message before a tool. Keep it in
  // the replay comparison, but never count it as the final answer.
  const deltas = events.filter((e) => e.type === "message.delta");
  const answer = deltas.filter((e) => e.seq > tools[1].seq);
  const answerId = answer[0]?.itemId;
  assert(
    answerId &&
      answer.every(
        (e) =>
          e.turnId === turnId &&
          e.itemId === answerId &&
          typeof e.payload.delta === "string",
      ),
  );
  assert(
    deltas.every(
      (e) =>
        e.seq > tools[1].seq ||
        (e.turnId === turnId &&
          e.itemId &&
          e.itemId !== answerId &&
          e.seq < tools[0].seq),
    ),
  );
  const ends = events.filter(
    (e) =>
      e.type === "item.completed" &&
      e.turnId === turnId &&
      e.itemId === answerId,
  );
  assert(ends.length === 1 && ends[0].seq > answer.at(-1)!.seq);
  assert.equal(
    answer
      .map((e) => e.payload.delta)
      .join("")
      .trim(),
    "DONE",
  );
}

export async function checkLocalTool(
  first: Probe,
  codex: CodexAppServer,
  reconnect: Reconnect,
  model: string,
  release?: () => Promise<void>,
  hooks?: {
    beforeDuplicateReplay?: (probe: Probe) => Promise<void>;
  },
) {
  const native = observe(codex);
  const startTurn = codex.startTurn;
  let sent = false;
  // Guard the fully assembled prompt on this probe instance, before the native RPC.
  codex.startTurn = async (thread, prompt, selection, mode, references) => {
    assert(
      !sent &&
        !mode &&
        selection?.id === model &&
        selection.effort === "medium" &&
        referencePrompt(prompt, references ?? {}) === expectedInput,
    );
    sent = true;
    return startTurn.call(codex, thread, prompt, selection, mode, references);
  };
  try {
    const { sessionId, threadId } = await first.command({
      type: "session.create",
      ...local,
    });
    assert(sessionId && threadId);
    const requestId = randomUUID();
    const request = {
      type: "turn.send",
      ...local,
      sessionId,
      messageId: randomUUID(),
      selection: { id: model, effort: "medium" },
      text,
    } as const;
    const { turnId } = await first.command(request, undefined, requestId);
    assert(turnId);
    await first.wait(
      () =>
        native.snapshot().invalid ||
        native.snapshot().terminal ||
        first.events.some(
          (e) =>
            e.type === "activity.updated" && e.payload.status === "running",
        ),
      45000,
    );
    const start = native.snapshot();
    assert(
      !start.invalid &&
        start.item &&
        start.turn === turnId &&
        start.carrier &&
        start.carrier !== threadId &&
        codex.threadModel(start.carrier) === model,
    );
    const second = await reconnect(async () => {
      assert(!native.snapshot().completed);
      await release?.();
      const deadline = Date.now() + 45000;
      while (!native.snapshot().terminal) {
        assert(!native.snapshot().invalid && Date.now() < deadline);
        await delay(25);
      }
    });
    const prefix = [...first.events];
    const open = await second.command({
      type: "session.open",
      sessionId,
      ...local,
    });
    assert(
      open.threadId === threadId &&
        open.sessionId === sessionId &&
        open.continuation === "local" &&
        open.readOnly === false,
    );
    await hooks?.beforeDuplicateReplay?.(second);
    assert.equal(
      (await second.command(request, undefined, requestId)).turnId,
      turnId,
    );
    assert.equal((await second.command(request)).turnId, turnId);
    assert.equal(
      (await second.command(request, undefined, randomUUID())).turnId,
      turnId,
    );
    await second.command(
      { ...request, text: "do not dispatch" },
      "request_id_conflict",
    );
    const events = await verifyPages(second, sessionId, threadId, prefix);
    verifyToolEvents(
      events,
      prefix.at(-1)!.seq,
      turnId,
      start.item,
      start.carrier,
    );
    assert(!native.snapshot().invalid);
    assert.deepEqual(native.snapshot().calls, ["thread/start", "turn/start"]);
    assert.equal(second.events.length, 0);
    return {
      before: prefix.length,
      recovered: events.length - prefix.length,
      turns: 1,
      tools: 1,
      historyRpc: 0,
      duplicateReceipts: 2,
      gapRepaired: true,
    };
  } finally {
    codex.startTurn = startTurn;
    native.close();
  }
}
