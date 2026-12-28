import assert from "node:assert/strict";
import test from "node:test";
import { isRunFact, type RunFact } from "@corax/protocol";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import { workflowFollowup } from "../src/features/workbench/workflow-followup.js";
import { executionError } from "../src/features/workbench/workflow-attempts.js";
import { translate } from "../src/i18n/index.js";
import { failedAttempt } from "./execution-failure-fixture.js";

for (const language of ["zh-CN", "en-US"] as const) {
  test(
    language +
      ": the selected failure stays local, while an old failure remains generic",
    () => {
      const messages = new Set<string>();
      for (const kind of [
        "limit",
        "auth",
        "connection",
        "stream_open",
        "stream_lost",
        "overloaded",
        "request",
        "internal",
      ]) {
        const code = "executor_codex_" + kind;
        const state = failedAttempt(code);
        const graph = state.workflows![0];
        const flow = projectFlow(state.plans![0], state.facts!, graph);
        assert.equal(flow.phase, "final");
        const node = flow.nodes[0].actual!;
        const t: Parameters<typeof executionError>[0] = (key) =>
          translate(language, key);
        const message = executionError(t, node.state, node.error!);
        assert(message.includes("Codex") && !message.includes(code));
        assert(!messages.has(message));
        messages.add(message);
        const draft = workflowFollowup(t, flow)!;
        assert(
          draft.includes("#4") &&
            draft.includes("#5") &&
            !draft.includes(code) &&
            !draft.includes(message),
        );
        assert.equal(
          executionError(t, "failed", "executor_failed"),
          t("stepExecutorFailed"),
        );
        assert.equal(
          executionError(t, "failed", code + "_extra"),
          t("flowFailure"),
        );
        node.error = "executor_failed";
        assert.equal(
          projectFlow(state.plans![0], state.facts!, graph).phase,
          "incomplete",
        );
      }
    },
  );
}

test("a native failure requires the binding on this attempt and cannot follow a stop or file intent", () => {
  const state = failedAttempt("executor_codex_connection");
  const [run, dispatch, bound, failure] = state.facts!;
  const step = state.plans![0].revision.draft.steps[0];
  const check = (facts: RunFact[]) =>
    projectFlow(
      state.plans![0],
      facts.map((f, i) => ({ ...f, index: i + 1 })),
    ).phase;
  assert.equal(check([run, dispatch, bound, failure]), "live");
  assert.equal(check([run, dispatch, failure]), "incomplete");
  assert.equal(
    check([
      run,
      dispatch,
      bound,
      { ...dispatch, state: "retry" },
      { ...dispatch, attempt: 2 },
      { ...failure, attempt: 2 },
    ]),
    "incomplete",
  );
  assert.equal(
    check([
      run,
      dispatch,
      bound,
      { ...dispatch, state: "stopping", detail: "stop_requested" },
      failure,
    ]),
    "incomplete",
  );
  assert(!isRunFact({ ...failure, harness: "api" }));
  assert(!isRunFact({ ...failure, harness: "checksum" }));
  assert(isRunFact({ ...failure, state: "succeeded" }));
  Object.assign(step, {
    allowedCapabilities: ["create"],
    workspaceScope: ["output.txt"],
    expectedArtifacts: ["output.txt"],
  });
  assert.equal(
    check([
      run,
      dispatch,
      bound,
      {
        ...dispatch,
        state: "intent",
        file: "output.txt",
        sha256: "a".repeat(64),
      },
      failure,
    ]),
    "incomplete",
  );
});
