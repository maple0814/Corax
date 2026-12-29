import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import assert from "node:assert/strict";
import test from "node:test";
import type { ConversationTurnTiming } from "../src/app/conversation-state.js";
import { ConversationTurnContext } from "../src/features/conversation/ConversationTurnContext.js";
import { ConversationTurnWork } from "../src/features/conversation/ConversationTurnWork.js";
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

function renderWork(active = false) {
  return renderToStaticMarkup(
    React.createElement(ConversationTurnWork, {
      timing,
      active,
      language: "en-US",
      t: (key) => translate("en-US", key),
      children: React.createElement("span", null, "details"),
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

test("renders native input, cumulative total and context window separately", () => {
  const markup = renderContext({
    turnId: "turn-1",
    source: "native",
    usage: { input: 85, total: 105, window: 100 },
    sampledAt: "2026-12-28T02:00:11.000Z",
  });

  assert.match(markup, /Turn usage/);
  assert.match(markup, /Native report/);
  assert.match(markup, />Input<\/small><strong>85<\/strong>/);
  assert.match(markup, />Cumulative<\/small><strong>105<\/strong>/);
  assert.match(markup, />Context limit<\/small><strong>100<\/strong>/);
  assert.match(markup, /aria-valuenow="85"/);
  assert.match(markup, /15 remaining/);
  assert.doesNotMatch(markup, />Output<\/small>/);
});

test("keeps native context ratio unavailable when the provider omits its window", () => {
  const markup = renderContext({
    turnId: "turn-1",
    source: "native",
    usage: { input: 85, total: 105, window: null },
    sampledAt: "2026-12-28T02:00:11.000Z",
  });

  assert.match(markup, /Context limit was not reported/);
  assert.doesNotMatch(markup, /<meter/);
});

test("does not call a conflicting native context window unavailable", () => {
  const markup = renderContext({
    turnId: "turn-1",
    source: "native",
    usage: { input: 101, total: 105, window: 100 },
    sampledAt: "2026-12-28T02:00:11.000Z",
  });

  assert.match(markup, /Input exceeds the context limit/);
  assert.doesNotMatch(markup, /Context limit was not reported/);
});

test("renders API input, output and total for each response", () => {
  const markup = renderContext({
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
  assert.match(renderContext(undefined, true), /Waiting for usage receipt/);
  assert.match(renderContext(undefined, false), /Usage not reported/);
});

test("keeps the turn usage summary outside the expandable turn activity", () => {
  assert.match(renderWork(), /Worked for/);
  assert.match(renderWork(true), /Thinking/);
  assert.doesNotMatch(renderWork(), /Turn usage/);
  assert.match(renderContext(undefined), /conversation-context-footer/);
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
