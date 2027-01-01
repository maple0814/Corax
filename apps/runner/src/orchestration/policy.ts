import {
  isNativeModel,
  remoteAgent,
  relayProfile,
  type AgentPolicy,
  type PlanDraft,
  type PlanRevision,
} from "@corax/protocol";
import type { Session } from "./session-port.js";
import type { Binding, Bound } from "../harness/worker.js";
import { remoteHarness, textHarness } from "../harness/text.js";
import { registry } from "../harness/registry.js";
import type { CodexAppServerPort } from "../codex/app-server.js";
import type { Providers } from "../providers/service.js";
import { compilePlan, type Profile } from "../domain/plan/admission.js";

export { delegationIntent, executionChoice } from "@corax/protocol";
export function mainIdentity(session: Session) {
  return session.turnAgent?.main && session.turnAgent.main !== "codex"
    ? session.turnAgent.main
    : `${session.providerInstance ?? "codex:unknown"}:${session.nativeId ?? session.threadId}`;
}
// An independent-only draft has no main executor in its binding digest.
// Check the planner against the accepted carrier even for those drafts.
export function matchesNativePlanner(
  session: Session,
  port: CodexAppServerPort,
  revision?: PlanRevision,
) {
  if (!revision || !port.threadModel) return true;
  const model = port.threadModel(session.nativeId ?? session.threadId);
  return isNativeModel(model) && model === revision.author;
}
export function assignSteps(
  draft: PlanDraft,
  policy: AgentPolicy,
  profiles: readonly Profile[],
  independent = false,
): PlanDraft {
  // Do not repair an invalid model response by assigning it to a trusted agent.
  compilePlan(draft, profiles);
  const work = draft.steps.filter((s) => s.executorProfileId !== "checksum");
  const byMain = (step: PlanDraft["steps"][number]) =>
    step.executorProfileId === "main";
  if (independent && !work.length) throw new Error("missing_executor");
  if (
    (independent || policy.participation === "coordinate") &&
    work.some(byMain)
  )
    throw new Error("main_unavailable");
  if (independent || policy.participation !== "selfFirst") return draft;
  if (!profiles.some((p) => p.id === "main"))
    throw new Error("main_unavailable");
  const implementations = work.filter((s) =>
    s.allowedCapabilities.includes("create"),
  );
  const proposed = implementations.length ? implementations : work;
  if (!proposed.length || proposed.some(byMain)) return draft;
  return {
    ...draft,
    steps: draft.steps.map((s) =>
      s === proposed[0] ? { ...s, executorProfileId: "main" } : s,
    ),
  };
}
export function mainBinding(
  session: Session,
  port: CodexAppServerPort,
  providers: Providers,
  base: Profile | undefined,
  policy: AgentPolicy,
  revision?: PlanRevision,
): Binding | undefined {
  if (policy.participation === "coordinate") return;
  const identity = mainIdentity(session);
  if (revision?.mainInstance && identity !== revision.mainInstance) return;
  const remote = providers.resolve(identity);
  const runtime = remoteAgent(identity);
  const instance = relayProfile(remote?.provider.routing, identity);
  if (runtime && !instance) return;
  // A remote main may be the only language executor in an edited plan.
  // Rebuild its own policy from that connection without requiring a local worker.
  if (
    !base &&
    remote &&
    revision?.executors?.some((p) => p.id === "main" && p.ref === identity)
  )
    base = registry(session.workspace, port, identity, providers).find(
      (b) => b.profile.ref === identity,
    )?.profile;
  if (!base) return;
  const threadId = session.nativeId ?? session.threadId;
  // A proposal may select a new model. At review and dispatch re-read the
  // accepted thread identity, never the last attempted selection.
  const model =
    remote?.model ??
    (revision && port.threadModel
      ? port.threadModel(threadId)
      : (session.turnAgent?.model ?? port.threadModel?.(threadId)));
  if (!model) return;
  if (
    !remote &&
    (!port.generateInThread ||
      port.identity?.version !== "0.177.4" ||
      !identity.startsWith("codex:"))
  )
    return;
  const generate = async (
    prompt: string,
    signal: AbortSignal,
    bound?: Bound,
  ) => {
    try {
      return await port.generateInThread!(
        threadId,
        prompt,
        model,
        signal,
        bound,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        ["executor_unknown", "executor_start"].includes(error.message)
      )
        session.status = "start_unknown";
      throw error;
    }
  };
  return {
    profile: {
      ...base,
      id: "main",
      model,
      harness: remote ? "api" : "codex",
      provider: remote?.provider.name ?? "codex",
      ref: remote?.ref,
      version:
        runtime && instance
          ? runtime + "@" + instance.runtimeVersion + "/text-v1"
          : remote
            ? "chat-v1"
            : port.identity?.version,
      concurrency: 1,
      agentInstanceId: instance?.instanceId ?? identity,
    },
    adapter: remote
      ? remoteHarness(providers, identity, instance?.instanceId)
      : textHarness({ generate }),
  };
}
