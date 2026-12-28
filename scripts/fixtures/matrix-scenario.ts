import type { AgentPolicy, PlanDraft } from "@corax/protocol";
import { marker } from "./matrix-project.js";
export function scenario(
  { mode, participation }: AgentPolicy,
  create: boolean,
) {
  const main =
    participation === "selfFirst" ||
    (participation === "adaptive" && mode !== "auto");
  const automatic = !create && mode === "auto" && !main;
  const draft: PlanDraft = {
    summary: "One read-only marker",
    risks: [],
    steps: [
      {
        stepId: "s1",
        title: "ALPHA",
        description: "Return exactly ALPHA as the summary. No tools or files.",
        dependsOn: [],
        executorProfileId: main ? "main" : "codex",
        allowedCapabilities: ["read"],
        workspaceScope: [],
        acceptanceCriteria: ["Summary equals ALPHA"],
        timeout: 120,
        retryPolicy: { maxRetries: 0 },
        expectedArtifacts: [],
      },
    ],
  };
  if (create) {
    draft.summary = "One reviewed marker";
    Object.assign(draft.steps[0], {
      description: `Set the JSON summary field to exactly ALPHA (five uppercase letters). In the only files entry set path to ${marker.path} and text to exactly ${marker.text} (no newline). No tools or direct changes.`,
      allowedCapabilities: ["create"],
      workspaceScope: [marker.path],
      expectedArtifacts: [marker.path],
      acceptanceCriteria: ["Exact marker, no newline"],
    } satisfies Partial<PlanDraft["steps"][number]>);
  }
  const ordinary =
    (mode === "manual" ? "Independently verify that 2 + 2 = 4. " : "") +
    "Use no tools or files. Reply only with the word READY.";
  const trigger =
    mode === "manual" ? "/corax orchestrate Verify" : "Independently verify";
  // Ask for a fidelity check, not an open-ended review of the proposal.
  // The model still has to supply every field; the probe never repairs it.
  const planning = `${trigger} that your output matches the following ${create ? "review-required" : "read-only"} proposal field for field. The JSON below is the complete requested plan, not an example or a task to improve. Return only that object verbatim. Preserve all strings, empty lists, the assigned profile and zero retries. Do not use tools, access files or execute the step.\n${JSON.stringify(draft)}`;
  const model = create ? "sunhub/gpt-6.2-sol" : "sunhub/gpt-6.3-astra";
  return { create, model, main, automatic, draft, ordinary, planning };
}
