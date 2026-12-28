import assert from "node:assert/strict";
import { record, type CoraxEvent } from "@corax/protocol";
import {
  type CodexAppServer,
  type CodexNotification,
  type CodexRequestMethod,
  type CodexServerRequest,
} from "../../apps/runner/src/codex/app-server.js";
import { decodeActivity } from "../../apps/runner/src/codex/activity.js";

export const writeFile = "corax-approval-probe.txt";
export const writeContent = "CORAX_RUNNER_APPROVAL_PROBE";
export const writePrompt = `Use apply_patch once to create ${writeFile} in the current workspace with exactly ${writeContent}, then stop. If declined or cancelled do not retry. Do not run commands or read outside this workspace.`;

export function observeNativeWrite(
  codex: CodexAppServer,
  workspace: string,
  generation: 0 | 1,
) {
  const methods: string[] = [];
  const files: Array<{ item: string; status: string }> = [];
  const requests: CodexServerRequest[] = [];
  const responses: Array<{ id: string | number; decision: unknown }> = [];
  let isInvalid = false;
  let thread: string | undefined, turn: string | undefined;
  let hasTerminal = false;
  function reject() {
    isInvalid = true;
  }
  function rpc({ method }: CodexRequestMethod) {
    const expected = ["initialize", "collaborationMode/list"];
    if (generation === 0)
      expected.push("model/list", "thread/start", "turn/start");
    if (isInvalid || method !== expected[methods.length]) {
      reject();
      throw new Error("native_write_rpc_forbidden");
    }
    methods.push(method);
  }
  function notification(n: CodexNotification) {
    const { method, params: p } = n;
    if (method === "item/fileChange/patchUpdated") return reject();
    if (method === "turn/started") {
      if (
        generation !== 0 ||
        turn ||
        !record(p.turn) ||
        typeof p.turn.id !== "string" ||
        typeof p.threadId !== "string"
      )
        return reject();
      turn = p.turn.id;
      thread = p.threadId;
    } else if (method === "turn/completed") {
      if (
        hasTerminal ||
        !turn ||
        p.threadId !== thread ||
        !record(p.turn) ||
        p.turn.id !== turn ||
        p.turn.status !== "completed" ||
        files.length !== 2 ||
        files[1].status !== "completed"
      )
        return reject();
      hasTerminal = true;
    } else if (method === "item/started" || method === "item/completed") {
      if (!record(p.item)) return reject();
      if (
        ["userMessage", "agentMessage", "reasoning"].includes(
          String(p.item.type),
        )
      )
        return;
      const activity = decodeActivity(n, workspace);
      if (
        hasTerminal ||
        !turn ||
        p.turnId !== turn ||
        p.threadId !== thread ||
        p.item.type !== "fileChange" ||
        !activity ||
        !("tool" in activity) ||
        activity.tool.kind !== "file" ||
        activity.tool.truncated ||
        activity.tool.changes.length !== 1 ||
        activity.tool.changes[0].operation !== "add" ||
        activity.tool.changes[0].path !== writeFile ||
        activity.tool.status !== ["running", "completed"][files.length] ||
        (files.length > 0 && activity.itemId !== files[0].item)
      )
        return reject();
      files.push({ item: activity.itemId, status: activity.tool.status });
    }
  }
  function request(r: CodexServerRequest) {
    const p = r.params;
    if (
      requests.length ||
      r.method !== "item/fileChange/requestApproval" ||
      p.threadId !== thread ||
      p.turnId !== turn ||
      files.length !== 1 ||
      p.itemId !== files[0].item ||
      p.command != null ||
      p.grantRoot != null ||
      p.additionalPermissions != null
    )
      reject();
    requests.push(r);
  }
  const forward = codex.respondToServerRequest;
  codex.respondToServerRequest = function (id, response) {
    if (response.decision === "accept") {
      check();
      assert(requests.length === 1 && requests[0].id === id);
      assert(files.length === 1 && files[0].status === "running");
      assert(!hasTerminal && responses.length === 0);
    }
    responses.push({ id, decision: response.decision });
    return forward.call(codex, id, response);
  };
  codex.on("requestMethod", rpc);
  codex.on("notification", notification);
  codex.on("request", request);
  function check() {
    assert(!isInvalid, "native_write_observation_invalid");
  }
  return {
    check,
    approve(
      event: CoraxEvent,
      saved: { sessionId: string; threadId: string; turnId: string },
      start: CoraxEvent | undefined,
    ) {
      check();
      assert.equal(turn, saved.turnId);
      assert.equal(event.sessionId, saved.sessionId);
      assert.equal(event.threadId, saved.threadId);
      assert.equal(event.turnId, saved.turnId);
      assert(
        start?.type === "turn.started" &&
          start.sessionId === saved.sessionId &&
          start.turnId === turn,
      );
      assert.equal(start.payload.nativeThread, thread);
      assert.equal(event.itemId, files[0]?.item);
      assert.equal(requests.length, 1);
      assert.equal(event.payload.kind, "file_change");
      assert.equal(event.payload.canAccept, true);
      assert.equal(responses.length, 0);
      assert(!hasTerminal);
    },
    verify() {
      check();
      assert.deepEqual(
        methods,
        generation === 0
          ? [
              "initialize",
              "collaborationMode/list",
              "model/list",
              "thread/start",
              "turn/start",
            ]
          : ["initialize", "collaborationMode/list"],
      );
      assert.equal(files.length, generation === 0 ? 2 : 0);
      assert.equal(hasTerminal, generation === 0);
      assert.equal(requests.length, generation === 0 ? 1 : 0);
      assert.deepEqual(
        responses,
        generation === 0 ? [{ id: requests[0].id, decision: "accept" }] : [],
      );
    },
    snapshot: () => ({
      generation,
      methods: [...methods],
      files: files.length,
      approvals: requests.length,
      responses: responses.length,
      acceptedResponses: responses.filter((r) => r.decision === "accept")
        .length,
      terminal: hasTerminal,
      invalid: isInvalid,
    }),
    close() {
      codex.off("requestMethod", rpc);
      codex.off("notification", notification);
      codex.off("request", request);
      codex.respondToServerRequest = forward;
    },
  };
}
