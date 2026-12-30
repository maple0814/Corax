import assert from "node:assert/strict";
import test from "node:test";
import {
  consistentAttempts,
  isRunFact,
  MAX_PLAN_INPUT_BYTES,
  MAX_PLAN_INPUT_FILE_BYTES,
  MAX_PLAN_INPUT_FILES,
  type PlanStep,
  type RunFact,
  isApiObservation,
  isCoraxEvent,
  isObservation,
} from "../src/index.js";

const response = {
  model: "service/snapshot-1",
  usage: { input: 10, output: 4, total: 14 },
};
const payload = { version: 1, kind: "api", responses: [response] };
const event = {
  version: 1,
  type: "agent.observed",
  sessionId: "s",
  threadId: "logical",
  turnId: "turn",
  seq: 1,
  eventId: "e1",
  occurredAt: "2026-12-25T00:00:00Z",
  payload,
};

test("API receipts use Corax turn identity and strict per-response counts", () => {
  assert(isCoraxEvent(event));
  assert(
    isApiObservation({
      ...payload,
      responses: [response, { model: null, usage: null }],
    }),
  );
  for (const invalid of [
    { ...payload, version: 2 },
    { ...payload, nativeThread: "invented" },
    { ...payload, origin: {} },
    { ...payload, responses: [] },
    { ...payload, responses: [response, response, response] },
    { ...payload, responses: [{ model: "", usage: null }] },
    ...[-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "10", null].map((input) => ({
      ...payload,
      responses: [{ ...response, usage: { ...response.usage, input } }],
    })),
    {
      ...payload,
      responses: [{ ...response, usage: { input: 10, output: 4, total: 15 } }],
    },
    { ...payload, responses: [{ ...response, raw: "private" }] },
  ])
    assert(!isApiObservation(invalid), JSON.stringify(invalid));
  assert(!isCoraxEvent({ ...event, turnId: undefined }));
  assert(!isCoraxEvent({ ...event, itemId: "unexpected" }));
});

test("optional cache details preserve old observations and reject impossible counts", () => {
  const nativeBase = {
    version: 1,
    kind: "usage",
    nativeThread: "native-thread",
    nativeTurn: "native-turn",
    usage: { input: 80, total: 120, window: 256 },
  };
  assert(isObservation(nativeBase));
  assert(
    isObservation({
      ...nativeBase,
      usage: {
        ...nativeBase.usage,
        output: 12,
        cachedInput: 70,
        cumulativeInput: 100,
        cumulativeOutput: 20,
        cumulativeCachedInput: 90,
      },
    }),
  );
  assert(
    !isObservation({
      ...nativeBase,
      usage: { ...nativeBase.usage, cachedInput: 81 },
    }),
  );
  assert(
    !isObservation({
      ...nativeBase,
      usage: {
        ...nativeBase.usage,
        cumulativeInput: 100,
        cumulativeCachedInput: 101,
      },
    }),
  );

  assert(
    isApiObservation({
      ...payload,
      responses: [
        {
          ...response,
          usage: { ...response.usage, cachedInput: 8 },
        },
      ],
    }),
  );
  assert(
    !isApiObservation({
      ...payload,
      responses: [
        {
          ...response,
          usage: { ...response.usage, cachedInput: 11 },
        },
      ],
    }),
  );
});

test("only a successful API attempt can carry one bounded nonempty receipt", () => {
  const apiResponse = { callId: "a", receipt: response };
  const fact = {
    runId: "run",
    revisionId: "rev",
    hash: "a".repeat(64),
    index: 4,
    state: "succeeded",
    stepId: "step",
    attempt: 1,
    harness: "api",
    model: "alias",
    apiResponse,
  };
  assert(isRunFact(fact));
  for (const patch of [
    { state: "failed" },
    { state: "dispatch" },
    { state: "bound", callId: "a" },
    { harness: "codex" },
    { apiResponse: { ...apiResponse, other: true } },
    { apiResponse: { ...apiResponse, receipt: { usage: null, model: null } } },
    {
      apiResponse: {
        ...apiResponse,
        receipt: { model: null, usage: { input: 10, output: 4, total: 15 } },
      },
    },
  ])
    assert(!isRunFact({ ...fact, ...patch }));
});

test("dispatch input receipts enforce file count and UTF-8 byte boundaries", () => {
  const base = {
    runId: "run",
    revisionId: "rev",
    hash: "a".repeat(64),
    index: 1,
    state: "dispatch" as const,
    stepId: "step",
    attempt: 1,
    harness: "api",
    model: "alias",
  };
  const receipt = (file: string, bytes: number) => ({
    file,
    bytes,
    sha256: "b".repeat(64),
  });
  const max = Array.from({ length: MAX_PLAN_INPUT_FILES }, (_, i) =>
    receipt(`file-${i}.txt`, MAX_PLAN_INPUT_BYTES / MAX_PLAN_INPUT_FILES),
  );
  assert(isRunFact({ ...base, inputs: max }));
  assert(
    !isRunFact({
      ...base,
      inputs: [...max, receipt("overflow.txt", 1)],
    }),
  );
  assert(
    !isRunFact({
      ...base,
      inputs: [receipt("too-large.txt", MAX_PLAN_INPUT_FILE_BYTES + 1)],
    }),
  );
  assert(
    !isRunFact({
      ...base,
      inputs: [receipt("total.txt", MAX_PLAN_INPUT_BYTES + 1)],
    }),
  );
});
test("an API receipt cannot borrow a sibling call, a previous attempt or an unbound legacy dispatch", () => {
  const step: PlanStep = {
    stepId: "one",
    title: "check",
    description: "read",
    executorProfileId: "custom",
    dependsOn: [],
    allowedCapabilities: ["read"],
    workspaceScope: [],
    expectedArtifacts: [],
    acceptanceCriteria: ["ok"],
    retryPolicy: { maxRetries: 1 },
    timeout: 30,
  };
  const d: RunFact = {
    runId: "run",
    revisionId: "rev",
    hash: "a".repeat(64),
    index: 1,
    state: "dispatch",
    stepId: "one",
    attempt: 1,
    harness: "api",
    model: "alias",
    inputs: [],
  };
  const bound = {
    ...d,
    inputs: undefined,
    state: "bound",
    callId: "old",
    index: 2,
  } as const;
  const result = {
    ...d,
    inputs: undefined,
    state: "succeeded",
    apiResponse: { callId: "old", receipt: response },
    index: 3,
  } as const;
  assert(consistentAttempts([step], [d, bound, result]));
  assert(!consistentAttempts([step], [d, result]));
  assert(!consistentAttempts([step], [{ ...d, inputs: undefined }, result]));
  const before: RunFact[] = [
    d,
    bound,
    { ...d, inputs: undefined, state: "retry", index: 3 },
    { ...d, index: 4, attempt: 2 },
    { ...bound, attempt: 2, index: 5, callId: "new" },
  ];
  assert(
    !consistentAttempts(
      [step],
      [...before, { ...result, attempt: 2, index: 6 }],
    ),
  );
  assert(
    consistentAttempts(
      [step],
      [
        ...before,
        {
          ...result,
          attempt: 2,
          index: 6,
          apiResponse: { callId: "new", receipt: response },
        },
      ],
    ),
  );
  const other = { ...step, stepId: "two" };
  assert(
    !consistentAttempts(
      [step, other],
      [
        d,
        bound,
        { ...d, stepId: "two" },
        { ...bound, stepId: "two", callId: "sibling" },
        { ...result, stepId: "two" },
      ],
    ),
  );
});
