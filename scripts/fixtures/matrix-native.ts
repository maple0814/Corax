import assert from "node:assert/strict";
import type { EventEmitter } from "node:events";
import { record } from "@corax/protocol";
import { marker } from "./matrix-project.js";
import { nativeFailureTag } from "./native-failure.js";
import type { scenario } from "./matrix-scenario.js";
import type {
  CodexAppServer,
  CodexNotification,
} from "../../apps/runner/src/codex/app-server.js";
type Failure =
  | "non_text_item"
  | "invalid_turn"
  | "unexpected_turn"
  | "interrupted"
  | "invalid_terminal"
  | "native_request"
  | "native_protocol"
  | "native_exit"
  | "input_guard"
  | "candidate_guard"
  | `turn_failed:${ReturnType<typeof nativeFailureTag>}`;
export type MatrixPort = Pick<
  CodexAppServer,
  | "providerInstanceId"
  | "threadModel"
  | "startTurn"
  | "generateCandidate"
  | "generateInThread"
> &
  Pick<EventEmitter, "on" | "off">;
export function observe(
  codex: MatrixPort,
  thread: string,
  test: ReturnType<typeof scenario>,
) {
  const { model } = test;
  let failure: Failure | undefined,
    stopped = false,
    calls = 0,
    executionAllowed = test.automatic;
  const started: string[][] = [],
    completed: string[][] = [];
  const fail = (reason: Failure) => {
    failure ??= reason;
  };
  const textOnly = (item: unknown) =>
    record(item) &&
    ["userMessage", "agentMessage", "reasoning", "plan"].some(
      (kind) => item.type === kind,
    );
  function notification({ method, params }: CodexNotification) {
    if (method === "item/started" || method === "item/completed") {
      if (!textOnly(params.item)) fail("non_text_item");
      return;
    }
    if (method !== "turn/started" && method !== "turn/completed") return;
    const { threadId, turn } = params;
    if (
      typeof threadId !== "string" ||
      !record(turn) ||
      typeof turn.id !== "string"
    )
      return fail("invalid_turn");
    if (
      turn.items !== undefined &&
      (!Array.isArray(turn.items) || !turn.items.every(textOnly))
    )
      return fail("non_text_item");
    if (method === "turn/started") started.push([threadId, turn.id]);
    else if (turn.status === "completed") completed.push([threadId, turn.id]);
    else if (turn.status === "failed")
      fail(`turn_failed:${nativeFailureTag(turn.error)}`);
    else
      fail(turn.status === "interrupted" ? "interrupted" : "invalid_terminal");
    if (started.length > calls || completed.length > calls)
      fail("unexpected_turn");
  }
  const request = () => fail("native_request");
  const diagnostic = () => fail("native_protocol");
  const exit = () => fail("native_exit");
  codex.on("notification", notification);
  codex.on("request", request);
  codex.on("diagnostic", diagnostic);
  codex.on("exit", exit);
  // Automatic runs may start before the WebSocket delivers the proposal.
  // Guard the last outbound call, not just the client-side review action.
  const send = codex.startTurn.bind(codex);
  codex.startTurn = async (id, text, selection, mode, references) => {
    try {
      assert(
        !stopped &&
          !failure &&
          !mode &&
          calls < 3 &&
          completed.length === calls,
      );
      if (calls < 2) {
        assert(
          selection
            ? selection.id === model
            : codex.threadModel(thread) === model,
        );
        assert(
          id === thread && text.endsWith(calls ? test.planning : test.ordinary),
        );
        assert.equal(
          text.startsWith("You are the read-only Corax planner."),
          calls === 1,
        );
      } else {
        assert(executionAllowed);
        assert.equal(id === thread, test.main);
        assert.equal(selection?.id, model);
        assert(text.startsWith("Complete ONLY this approved step."));
        assert.deepEqual(JSON.parse(text.split("\n").at(-1)!), {
          step: test.draft.steps[0],
          files: [],
        });
      }
      calls++;
    } catch {
      fail("input_guard");
      throw new Error("matrix_input_refused");
    }
    return send(id, text, selection, mode, references);
  };
  if (test.create) {
    const check = (raw: string) => {
      let stage = "order";
      try {
        assert(
          !stopped &&
            !failure &&
            executionAllowed &&
            calls === 3 &&
            completed.length === 3,
        );
        stage = "json";
        const value: unknown = JSON.parse(raw);
        stage = "shape";
        assert(
          record(value) &&
            Array.isArray(value.files) &&
            value.files.length === 1 &&
            record(value.files[0]),
        );
        stage = "summary";
        assert.equal(value.summary, test.draft.steps[0].title);
        stage = "path";
        assert.equal(value.files[0].path, marker.path);
        stage = "bytes";
        assert.equal(value.files[0].text, marker.text);
        stage = "extra_fields";
        assert.deepEqual(value, {
          summary: test.draft.steps[0].title,
          files: [marker],
        });
        return raw;
      } catch {
        console.error("candidate refused:", stage);
        fail("candidate_guard");
        throw new Error("matrix_candidate_refused");
      }
    };
    const main = codex.generateInThread.bind(codex);
    const independent = codex.generateCandidate.bind(codex);
    codex.generateInThread = async (...args) => {
      assert(test.main && executionAllowed && args[0] === thread);
      return check(await main(...args));
    };
    codex.generateCandidate = async (...args) => {
      assert(!test.main && executionAllowed);
      return check(await independent(...args));
    };
  }
  return {
    reason: () => failure,
    stop() {
      // Outbound guards stay closed even while the runner drains.
      stopped = true;
      codex.off("notification", notification);
      codex.off("request", request);
      codex.off("diagnostic", diagnostic);
      codex.off("exit", exit);
    },
    started,
    completed,
    count: () => calls,
    allowReviewedStep() {
      assert(!stopped && !executionAllowed && calls === 2 && !failure);
      executionAllowed = true;
    },
  };
}
