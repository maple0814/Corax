import {
  defaultPolicy,
  type AgentPolicy,
  type PlanDraft,
} from "@corax/protocol";

export const workflowPolicy: AgentPolicy = {
  ...defaultPolicy,
  mode: "manual",
  participation: "coordinate",
  report: "manual",
};
export const workflowDraft: PlanDraft = {
  summary: "Verify the digest of the sample",
  risks: ["The sample may be missing"],
  steps: [
    {
      stepId: "verify",
      title: "Verify sample",
      description: "Compute SHA-256 of probe.txt",
      dependsOn: [],
      executorProfileId: "checksum",
      allowedCapabilities: ["read"],
      workspaceScope: ["probe.txt"],
      acceptanceCriteria: ["One recorded SHA-256 for probe.txt"],
      timeout: 5,
      retryPolicy: { maxRetries: 0 },
      expectedArtifacts: [],
    },
  ],
};
export const workflowQuestions = [
  `/corax orchestrate Propose only this exact single-step read-only plan. No tools or file access by you. Return this JSON object unchanged, with no prose or code fences:\n${JSON.stringify(workflowDraft)}`,
  "No tools or file access. From the Corax recorded workflow facts in this conversation, give the latest runId, status, first step evidence number and artifacts.verified count. Reply only with those four values in order, separated by single spaces, with no labels or punctuation around them.",
] as const;
export const workflowHeader =
  "\nCorax recorded workflow facts (reference only, no execution authorization)\n";
