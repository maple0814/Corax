import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import assert from "node:assert/strict";
import test from "node:test";
import type { ConversationActivity } from "../src/app/conversation-state.js";
import { translate } from "../src/i18n/index.js";
import {
  ConversationWorkGroup,
  conversationActivityMode,
  conversationActivityStatusCounts,
} from "../src/features/conversation/ConversationWorkGroup.js";

Object.assign(globalThis, { React });

type ActivityStatus = NonNullable<
  ConversationActivity["execution"]
>["tool"]["status"];
const activityDetails = {
  running: "working",
  completed: "activityCompleted",
  failed: "activityFailed",
  declined: "activityDeclined",
} as const;

function activity(
  id: string,
  status: ActivityStatus,
  detail: ConversationActivity["detail"] = activityDetails[status],
): ConversationActivity {
  return {
    id,
    label: "approvalCommandText",
    detail,
    occurredAt: "2026-12-28T12:00:00.000Z",
    execution: {
      turnId: "turn-1",
      itemId: id,
      firstSeq: 1,
      statusSeq: 2,
      tool: {
        kind: "command",
        status,
        command: `command-${id}`,
        exitCode: status === "completed" ? 0 : null,
        truncated: false,
      },
      output: "",
      truncated: false,
    },
  };
}

test("only brief density groups tool activities", () => {
  assert.equal(conversationActivityMode("brief"), "summary");
  assert.equal(conversationActivityMode("standard"), "individual");
  assert.equal(conversationActivityMode("detailed"), "individual");
  assert.equal(conversationActivityMode("full"), "individual");
});

test("brief summary keeps unconfirmed tools out of the running count", () => {
  const counts = conversationActivityStatusCounts([
    activity("running", "running"),
    activity("declined", "declined"),
    activity("failed", "failed"),
    activity("unknown", "running", "turnStateUnknown"),
  ]);

  assert.deepEqual(counts, {
    running: 1,
    failed: 1,
    declined: 1,
    unknown: 1,
  });
});

test("standard density renders each tool as a separately expandable row", () => {
  const markup = renderToStaticMarkup(
    React.createElement(ConversationWorkGroup, {
      activities: [
        activity("first", "running"),
        activity("second", "completed"),
      ],
      density: "standard",
      language: "en-US",
      t: (key) => translate("en-US", key),
    }),
  );

  assert.match(markup, /class="conversation-activity-rows"/);
  assert.match(markup, /data-density="standard"/);
  assert.equal((markup.match(/role="listitem"/g) ?? []).length, 2);
  assert.match(markup, /aria-label="Tool calls"/);
  assert.equal((markup.match(/aria-expanded="false"/g) ?? []).length, 2);
  assert.equal((markup.match(/data-reading=/g) ?? []).length, 2);
});

test("detailed density opens each tool row and brief density keeps state summary", () => {
  const activities = [
    activity("running", "running"),
    activity("failed", "failed"),
  ];
  const detailed = renderToStaticMarkup(
    React.createElement(ConversationWorkGroup, {
      activities,
      density: "detailed",
      language: "en-US",
      t: (key) => translate("en-US", key),
    }),
  );
  const brief = renderToStaticMarkup(
    React.createElement(ConversationWorkGroup, {
      activities: [
        ...activities,
        activity("declined", "declined"),
        activity("unknown", "running", "turnStateUnknown"),
      ],
      density: "brief",
      language: "en-US",
      t: (key) => translate("en-US", key),
    }),
  );

  assert.equal((detailed.match(/aria-expanded="true"/g) ?? []).length, 2);
  assert.match(detailed, /command-running/);
  assert.match(detailed, /command-failed/);
  assert.match(brief, /4 calls/);
  assert.match(brief, /1 running/);
  assert.match(brief, /1 failed/);
  assert.match(brief, /1 declined/);
  assert.match(brief, new RegExp(translate("en-US", "turnStateUnknown")));
  assert.match(brief, /<summary[^>]*aria-expanded="false"/);
});
