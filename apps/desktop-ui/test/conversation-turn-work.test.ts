import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import assert from "node:assert/strict";
import test from "node:test";
import type {
  ConversationTurnTiming,
  ConversationUiState,
} from "../src/app/conversation-state.js";
import {
  ConversationTurnContext,
  TurnUsageSummary,
} from "../src/features/conversation/ConversationTurnContext.js";
import { ConversationTurnWork } from "../src/features/conversation/ConversationTurnWork.js";
import { ConversationMetrics } from "../src/features/conversation/ConversationMetrics.js";
import {
  turnLiveActivity,
  type TurnLiveActivity,
} from "../src/features/conversation/turn-live-activity.js";
import { conversationTimeline } from "../src/features/conversation/timeline.js";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import {
  projectTurnUsage,
  type ConversationTurnUsage,
} from "../src/features/conversation/turn-usage.js";
import { translate } from "../src/i18n/index.js";
import type { CoraxEvent } from "@corax/protocol";

Object.assign(globalThis, { React });

const timing: ConversationTurnTiming = {
  turnId: "turn-1",
  firstSeq: 1,
  startedAt: "2026-12-28T02:00:00.000Z",
  endedAt: "2026-12-28T02:00:12.000Z",
  outcome: "completed",
};

const started = {
  turnId: timing.turnId,
  firstSeq: 1,
  startedAt: timing.startedAt,
};

function renderWork(live?: TurnLiveActivity) {
  return renderToStaticMarkup(
    React.createElement(ConversationTurnWork, {
      timing: live ? started : timing,
      live,
      language: "en-US",
      t: (key) => translate("en-US", key),
    }),
  );
}

function renderContext(
  usage: ConversationTurnUsage | undefined,
  active = false,
) {
  return renderToStaticMarkup(
    React.createElement(ConversationTurnContext, {
      timings: [timing],
      usages: usage ? [usage] : [],
      activeTurnId: active ? timing.turnId : undefined,
      language: "en-US",
      t: (key) => translate("en-US", key),
    }),
  );
}

function renderUsageSummary(
  usage: ConversationTurnUsage | undefined,
  active = false,
) {
  return renderToStaticMarkup(
    React.createElement(TurnUsageSummary, {
      usage,
      active,
      language: "en-US",
      t: (key) => translate("en-US", key),
    }),
  );
}

function event(
  payload: Record<string, unknown>,
  turnId = "turn-1",
): CoraxEvent {
  return {
    version: 1,
    eventId: `event-${turnId}`,
    seq: 1,
    type: "agent.observed",
    sessionId: "session-1",
    threadId: "thread-1",
    turnId,
    occurredAt: "2026-12-28T02:00:11.000Z",
    payload,
  };
}

test("renders the context ratio bar and keeps cumulative native usage available", () => {
  const usage: ConversationTurnUsage = {
    turnId: "turn-1",
    source: "native",
    usage: { input: 85, total: 105, window: 100 },
    sampledAt: "2026-12-28T02:00:11.000Z",
  };
  const markup = renderUsageSummary(usage);

  assert.match(markup, /Context/);
  assert.match(markup, /85\/100 \(85%\)/);
  assert.match(markup, /Native report/);
  assert.match(markup, /Input · 85/);
  assert.match(markup, /Cumulative · 105/);
  assert.match(markup, /aria-valuenow="85"/);
  assert.match(markup, /15 remaining/);
  assert.doesNotMatch(markup, />Output<\/small>/);
  assert.match(renderContext(usage), /composer-context-ring/);
  assert.match(renderContext(usage), /Context · 85\/100 \(85%\)/);
});

test("shows three live metric readings and keeps their cards closed until selected", () => {
  const markup = renderToStaticMarkup(
    React.createElement(ConversationMetrics, {
      conversation: {
        ...initialConversationState,
        turnStatus: "running",
        turnId: "turn-1",
        turnCount: 1,
        turnTimings: [started],
        meter: { native: new Map(), main: "main:turn-1" },
        instances: [
          {
            key: "main:turn-1",
            turn: "turn-1",
            thread: "native-1",
            role: "main",
            state: "running",
            start: timing.startedAt,
            updated: timing.startedAt,
            usage: {
              input: 80,
              total: 120,
              window: 256,
              cumulativeInput: 80,
              cumulativeOutput: 40,
              cumulativeCachedInput: 60,
            },
          },
        ],
      },
      ready: true,
      t: (key) => translate("en-US", key),
      language: "en-US",
    }),
  );
  assert.equal(
    (markup.match(/class="conversation-metric-trigger"/g) ?? []).length,
    3,
  );
  assert.match(
    markup,
    /data-panel="session"[\s\S]*data-panel="tokens"[\s\S]*data-panel="context"/,
  );
  assert.match(markup, /aria-label="Token usage · 120 tok"/);
  assert.match(markup, /aria-label="Context used · 31%"/);
  assert.match(markup, /aria-label="Current response · —"/);
  assert.match(markup, />120 tok<\/span>/);
  assert.match(markup, />31%<\/span>/);
  assert.doesNotMatch(markup, /tok\/s/);
  assert.doesNotMatch(markup, /Cache hit rate/);
  assert.doesNotMatch(markup, /System prompt/);
  assert.doesNotMatch(markup, /1 turns · 0 tool calls/);
});

test("keeps the token entry available when a replay has no turn timing", () => {
  const markup = renderToStaticMarkup(
    React.createElement(ConversationMetrics, {
      ready: true,
      conversation: {
        ...initialConversationState,
        turnUsages: [
          {
            turnId: "turn-1",
            source: "api",
            responses: [
              {
                model: "service/snapshot-1",
                usage: { input: 10, output: 5, total: 15 },
              },
            ],
            sampledAt: timing.endedAt!,
          },
        ],
      },
      t: (key) => translate("en-US", key),
      language: "en-US",
    }),
  );
  assert.match(markup, /aria-label="Token usage · —"/);
  assert.doesNotMatch(markup, /15 tokens/);
});

test("formats the floating context reading with a compact ratio", () => {
  const usage: ConversationTurnUsage = {
    turnId: "turn-1",
    source: "native",
    usage: { input: 102_600, total: 174_800, window: 256_500 },
    sampledAt: "2026-12-28T02:00:11.000Z",
  };
  assert.match(renderUsageSummary(usage), /102\.6k\/256\.5k \(40%\)/);
  assert.match(renderContext(usage), /Context · 102\.6k\/256\.5k \(40%\)/);
});

test("keeps native context ratio unavailable when the provider omits its window", () => {
  const markup = renderUsageSummary({
    turnId: "turn-1",
    source: "native",
    usage: { input: 85, total: 105, window: null },
    sampledAt: "2026-12-28T02:00:11.000Z",
  });

  assert.match(markup, /Context limit was not reported/);
  assert.doesNotMatch(markup, /<meter/);
});

test("does not call a conflicting native context window unavailable", () => {
  const markup = renderUsageSummary({
    turnId: "turn-1",
    source: "native",
    usage: { input: 101, total: 105, window: 100 },
    sampledAt: "2026-12-28T02:00:11.000Z",
  });

  assert.match(markup, /Input exceeds the context limit/);
  assert.doesNotMatch(markup, /Context limit was not reported/);
});

test("renders API input, output and total for each response", () => {
  const markup = renderUsageSummary({
    turnId: "turn-1",
    source: "api",
    responses: [
      {
        model: "service/snapshot-1",
        usage: { input: 12, output: 3, total: 15 },
      },
      { model: null, usage: null },
    ],
    sampledAt: "2026-12-28T02:00:11.000Z",
  });

  assert.match(markup, /API receipt/);
  assert.match(markup, />Input<\/small><strong>12<\/strong>/);
  assert.match(markup, />Output<\/small><strong>3<\/strong>/);
  assert.match(markup, />Total<\/small><strong>15<\/strong>/);
  assert.match(markup, /Response 2/);
  assert.match(markup, /Usage not reported/);
});

test("distinguishes pending active usage from unavailable completed usage", () => {
  assert.match(
    renderUsageSummary(undefined, true),
    /Waiting for usage receipt/,
  );
  assert.match(renderUsageSummary(undefined, false), /Usage not reported/);
  assert.match(renderContext(undefined, true), /Waiting for usage receipt/);
});

test("keeps the turn usage summary outside the expandable turn activity", () => {
  assert.match(renderWork(), /Worked for/);
  assert.match(renderWork({ kind: "thinking" }), /Thinking/);
  assert.doesNotMatch(renderWork(), /<summary|<details/);
  assert.doesNotMatch(renderWork({ kind: "answer" }), /Thinking|<summary/);
  assert.doesNotMatch(renderWork(), /Turn usage/);
  assert.match(renderContext(undefined), /composer-context-usage/);
});

test("does not invent API context capacity or render an occupancy ring", () => {
  const usage: ConversationTurnUsage = {
    turnId: "turn-1",
    source: "api",
    responses: [
      {
        model: "service/snapshot-1",
        usage: { input: 102600, output: 3000, total: 105600 },
      },
    ],
    sampledAt: "2026-12-28T02:00:11.000Z",
  };
  const trigger = renderContext(usage);
  assert.match(trigger, /Context limit was not reported/);
  assert.doesNotMatch(trigger, /aria-valuenow/);
  assert.match(renderUsageSummary(usage), /API receipt/);
  assert.match(
    renderUsageSummary(usage),
    />Input<\/small><strong>102,600<\/strong>/,
  );
});

test("turn duration avoids repeating public progress and command rows", () => {
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "session-1",
    threadId: "thread-1",
  };
  let seq = 0;
  function send(
    type: CoraxEvent["type"],
    itemId: string,
    payload: Record<string, unknown>,
  ) {
    seq++;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        ...event(payload),
        type,
        itemId,
        seq,
        eventId: `event-${seq}`,
      },
    });
    const row = conversationTimeline(
      state.messages,
      state.activities,
      state.progress,
      state.turnTimings,
      true,
    ).find((candidate) => candidate.kind === "turnWork");
    return row?.kind === "turnWork"
      ? turnLiveActivity(row.timing, row.details, state)
      : undefined;
  }
  const command = (command: string, status: string) => ({
    kind: "command",
    status,
    command,
    exitCode: null,
    truncated: false,
  });
  assert.equal(send("turn.started", "start", {})?.kind, "thinking");
  const progress = send("message.delta", "note", {
    publicProgress: true,
    delta: "Checking tests",
  });
  assert.equal(progress?.kind, "progress");
  assert.doesNotMatch(renderWork(progress), /Checking tests/);
  const firstTool = send(
    "activity.updated",
    "one",
    command("npm test", "running"),
  );
  assert.equal(firstTool?.kind, "tool");
  const parallel = send(
    "activity.updated",
    "two",
    command("npm run build", "running"),
  );
  assert.equal(parallel?.kind, "tool");
  assert.doesNotMatch(renderWork(parallel), /npm run build|2 running/);
  const remaining = send(
    "activity.updated",
    "two",
    command("npm run build", "completed"),
  );
  assert.equal(remaining?.kind, "tool");
  assert.doesNotMatch(renderWork(remaining), /npm test|2 running|Thinking/);
  const failed = send("activity.updated", "one", command("npm test", "failed"));
  assert.equal(failed?.kind, "tool");
  assert.doesNotMatch(renderWork(failed), /npm test|Failed/);
  const continued = send("message.delta", "note", {
    publicProgress: true,
    delta: " again",
  });
  assert.equal(continued?.kind, "progress");
  assert.doesNotMatch(renderWork(continued), /Checking tests again/);
  const reply = send("message.delta", "reply", { delta: "Final response" });
  assert.equal(reply?.kind, "answer");
  assert.doesNotMatch(
    renderWork(reply),
    /Thinking|Checking tests|Final response/,
  );
  assert.equal(send("turn.completed", "end", {}), undefined);
});

test("the activity line stays with its turn and prioritizes pending decisions and stopping", () => {
  const state = {
    ...initialConversationState,
    turnId: timing.turnId,
    turnStatus: "running" as const,
    userInputs: [
      {
        turnId: "other",
        inputId: "question",
        itemId: "one",
        questions: [],
        status: "pending" as const,
      },
    ],
    approvals: [
      {
        turnId: "other",
        approvalId: "approval",
        kind: "command" as const,
        status: "requested" as const,
        canAccept: true,
        responseState: "idle" as const,
        occurredAt: timing.startedAt,
        expiresAt: timing.startedAt,
      },
    ],
  };
  const live = () => turnLiveActivity(started, [], state);
  assert.equal(live()?.kind, "thinking");
  state.userInputs[0]!.turnId = timing.turnId;
  assert.equal(live()?.kind, "input");
  state.approvals[0]!.turnId = timing.turnId;
  assert.match(renderWork(live()), /Approval required/);
  assert.equal(
    turnLiveActivity(started, [], {
      ...state,
      turnStatus: "interrupt_requested",
    })?.kind,
    "stopping",
  );
  assert.equal(turnLiveActivity(timing, [], state), undefined);
  assert.equal(
    turnLiveActivity({ ...started, turnId: "other" }, [], state),
    undefined,
  );
});

test("unconfirmed file activity never counts as running or borrows another turn's progress", () => {
  const live = turnLiveActivity(
    started,
    [
      {
        kind: "activityGroup",
        key: "files",
        turnId: timing.turnId,
        activities: [
          {
            id: "edit",
            label: "activityFiles",
            detail: "turnStateUnknown",
            occurredAt: timing.startedAt,
            execution: {
              turnId: timing.turnId,
              itemId: "edit",
              firstSeq: 2,
              statusSeq: 2,
              output: "not a label",
              truncated: false,
              tool: {
                kind: "file",
                status: "running",
                truncated: false,
                changes: [{ operation: "update", path: "src/main.ts" }],
              },
            },
          },
        ],
      },
      {
        kind: "progress",
        key: "other",
        progress: {
          turnId: "other",
          itemId: "note",
          id: "note",
          firstSeq: 3,
          lastSeq: 4,
          text: "Other turn",
        },
      },
    ],
    {
      ...initialConversationState,
      turnId: timing.turnId,
      turnStatus: "running",
    },
  );
  assert.ok(live?.kind === "tool");
  assert.equal(live.unknown, true);
  assert.equal(live.running, 0);
  const markup = renderWork(live);
  assert.doesNotMatch(
    markup,
    /src\/main\.ts|running tools|Editing files|not a label|Other turn/,
  );
});

test("does not project child or late usage into the root turn", () => {
  const child = projectTurnUsage(
    [],
    event({
      version: 1,
      kind: "usage",
      origin: {
        runId: "run-1",
        stepId: "step-1",
        attempt: 1,
        thread: "thread-1",
        turn: "turn-1",
      },
      nativeThread: "child-thread",
      nativeTurn: "child-turn",
      usage: { input: 10, total: 20, window: 100 },
    }),
  );
  assert.deepEqual(child, []);

  const root = projectTurnUsage(
    [],
    event({
      version: 1,
      kind: "usage",
      nativeThread: "thread-1",
      nativeTurn: "turn-1",
      usage: { input: 10, total: 20, window: 100 },
    }),
  );
  assert.equal(root.length, 1);
  assert.deepEqual(
    projectTurnUsage(
      root,
      event(
        root[0]
          ? {
              version: 1,
              kind: "usage",
              nativeThread: "thread-1",
              nativeTurn: "turn-1",
              usage: { input: 11, total: 21, window: 100 },
            }
          : {},
      ),
      ["turn-1"],
    ),
    root,
  );
});
