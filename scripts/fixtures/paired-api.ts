import assert from "node:assert/strict";
import {
  Credentials,
  type Vault,
} from "../../apps/runner/src/providers/credentials.js";
import { dirname, join } from "node:path";
import {
  isApiKey,
  isRemoteModel,
  providerUrl,
  remoteRef,
  type PlanDraft,
} from "@corax/protocol";
import { projectRoot } from "../../apps/runner/src/config/index.js";
import { Providers } from "../../apps/runner/src/providers/service.js";
import { redactSensitiveText } from "../../apps/runner/src/security/redaction.js";
import { providerProbeConfiguration } from "./provider-probe-env.js";

export const outputs = [
  {
    path: "guard.js",
    text: "export function shouldCredit(seen) { return !seen; }",
  },
  {
    path: "notify.js",
    text: "export function shouldNotify(credited) { return credited; }",
  },
] as const;
export const proposal: PlanDraft = {
  summary: "Payment callback guards",
  risks: [],
  steps: outputs.map(({ path, text }, i) => ({
    stepId: i ? "notify" : "guard",
    title: i ? "Notification" : "Duplicate guard",
    description: `Create ${path} with exactly this single line and no trailing newline: ${text}`,
    executorProfileId: i ? "custom2" : "custom",
    dependsOn: [],
    workspaceScope: [path],
    allowedCapabilities: ["create"],
    expectedArtifacts: [path],
    acceptanceCriteria: ["Exact single line"],
    timeout: 90,
    retryPolicy: { maxRetries: 0 },
  })),
};
const proposalQuestion = (draft: PlanDraft) =>
  `/corax orchestrate Return a JSON plan with the exact summary and steps below. Keep every step field and string exactly as given, including assignments, capabilities, workspace scope, acceptance criteria and retry policy. You may add concrete risk strings, but do not remove explicit risks or invent steps, files or permissions. No tools, files or implementation during planning. ${JSON.stringify(draft)}`;
export const question = proposalQuestion(proposal);

export function assertProposalContract(actual: PlanDraft, expected = proposal) {
  assert.equal(actual.summary, expected.summary);
  assert.deepEqual(actual.steps, expected.steps);
  assert(
    actual.risks.length >= expected.risks.length &&
      expected.risks.every((risk) => actual.risks.includes(risk)),
  );
}
export function desktopScenario(retry: boolean) {
  const draft: PlanDraft = retry
    ? {
        ...proposal,
        steps: proposal.steps.map((step, i) =>
          i ? step : { ...step, retryPolicy: { maxRetries: 1 } },
        ),
      }
    : proposal;
  return {
    proposal: draft,
    question: proposalQuestion(draft),
    retryable: retry,
    graphIndex: retry ? 24 : 20,
  };
}
export const planner = "gpt-6.3-astra";
export const interventionProposal: PlanDraft = {
  summary: "Two independent read-only markers",
  risks: [],
  steps: ["guard", "notify"].map((stepId, i) => ({
    stepId,
    title: stepId,
    description: `Return exactly ${i ? "BETA" : "ALPHA"} as the summary. No tools or files.`,
    executorProfileId: i ? "custom2" : "custom",
    dependsOn: [],
    allowedCapabilities: ["read"],
    workspaceScope: [],
    expectedArtifacts: [],
    acceptanceCriteria: [`Summary equals ${i ? "BETA" : "ALPHA"}`],
    timeout: 120,
    retryPolicy: { maxRetries: i ? 0 : 1 },
  })),
};
export const interventionQuestion = `/corax orchestrate Return this exact proposed JSON object unchanged. Keep every field and string exactly as given, including the empty risks array. No tools, files or implementation during planning. ${JSON.stringify(interventionProposal)}`;
export function pairedApi(
  live: boolean,
  resume = false,
  offlineDispatch?: (
    i: number,
    signal?: AbortSignal,
    attempt?: number,
  ) => Promise<void>,
  options: {
    retryable?: boolean;
    proposal?: PlanDraft;
    question?: string;
    results?: Array<{ summary: string; files: [] }>;
  } = {},
) {
  assert(!live || !offlineDispatch);
  const { api1, api2, key1, key2, model1, model2 } =
    providerProbeConfiguration(live);
  assert(
    isRemoteModel(model1) &&
      isRemoteModel(model2) &&
      isApiKey(key1) &&
      isApiKey(key2),
  );
  const bases = [api1, api2].map((raw) => {
    const base = providerUrl(raw);
    assert(base?.startsWith("https://") && base === redactSensitiveText(base));
    return new URL(base).pathname === "/" ? base + "/v1" : base;
  });
  const keys = [key1, key2],
    models = [planner, model1, model2];
  const selectedProposal = options.proposal ?? proposal;
  const selectedQuestion = options.question ?? question;
  assert(
    keys.every(isApiKey) &&
      models.every(isRemoteModel) &&
      model1 !== planner &&
      bases[0] !== bases[1],
  );
  const calls = new Map<number, number>(),
    catalogs = new Set<number>();
  let approved = false;
  let reviewed = selectedProposal;
  const request: typeof fetch = async (url, init) => {
    const connection = bases.findIndex(
      (base) =>
        String(url) === `${base}/models` ||
        String(url) === `${base}/chat/completions`,
    );
    assert(
      connection >= 0 &&
        init?.redirect === "error" &&
        new Headers(init.headers).get("Authorization") ===
          `Bearer ${keys[connection]}`,
    );
    let payload: object;
    if (String(url).endsWith("/models")) {
      assert(!resume && !init.method && !catalogs.has(connection));
      catalogs.add(connection);
      payload = {
        data: (connection ? [model2] : [planner, model1]).map((id) => ({ id })),
      };
    } else {
      assert(
        init.method === "POST" &&
          typeof init.body === "string" &&
          !keys.some((key) => String(init.body).includes(key)),
      );
      const body = JSON.parse(init.body),
        prompt = body.messages[0].content;
      assert(
        typeof prompt === "string" &&
          body.messages.length === 1 &&
          !body.stream &&
          !body.tools &&
          !prompt.includes(projectRoot()),
      );
      const i = connection ? 2 : body.model === planner ? 0 : 1;
      const attempt = (calls.get(i) ?? 0) + 1;
      assert(body.model === models[i]);
      assert(
        !calls.has(i) || (!!options.retryable && i === 1 && attempt === 2),
      );
      if (!i)
        assert(
          !resume &&
            !approved &&
            prompt.startsWith("You are the read-only Corax planner.") &&
            prompt.endsWith(selectedQuestion) &&
            prompt.includes('"id":"custom2"'),
        );
      else {
        assert(
          (approved ||
            (!live && offlineDispatch && (resume || options.retryable))) &&
            prompt.startsWith("Complete ONLY this approved step."),
        );
        assert.deepEqual(JSON.parse(prompt.slice(prompt.indexOf("\n") + 1)), {
          step: reviewed.steps[i - 1],
          files: [],
        });
      }
      calls.set(i, attempt);
      if (i && offlineDispatch)
        await offlineDispatch(i, init.signal ?? undefined, attempt);
      payload = {
        model: offlineDispatch && i ? `returned-${i}` : models[i],
        ...(offlineDispatch
          ? {
              usage: {
                prompt_tokens: 100 + i,
                completion_tokens: 2 * i,
                total_tokens: 100 + 3 * i,
              },
            }
          : {}),
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify(
                i
                  ? (options.results?.[i - 1] ?? {
                      summary: "Done",
                      files: [outputs[i - 1]],
                    })
                  : selectedProposal,
              ),
            },
          },
        ],
      };
    }
    if (!live) return Response.json(payload);
    const response = await fetch(url, init);
    console.log(
      "provider",
      connection + 1,
      init.method ?? "GET",
      response.status,
    );
    return response;
  };
  const vault = new Map<string, string>();
  const credential: Vault = (account) => ({
    getPassword: () => vault.get(account) ?? null,
    setPassword: (value) => {
      vault.set(account, value);
    },
    deletePassword: () => vault.delete(account),
  });
  return {
    counts: () => ({
      catalogs: catalogs.size,
      planner: Number(calls.has(0)),
      first: calls.get(1) ?? 0,
      second: calls.get(2) ?? 0,
    }),
    approve: () => {
      approved = true;
    },
    clear: () => vault.clear(),
    create: (history: string) => new Providers(history, credential, request),
    restore(providers: Providers, history: string, draft: PlanDraft) {
      assert(resume && !approved && !vault.size);
      const all = providers.settings().providers;
      assert(
        all.length === 2 &&
          all.every(
            (p, i) =>
              p.baseUrl === bases[i] &&
              p.name === `api${i + 1}` &&
              p.models.includes(models[i + 1]),
          ) &&
          all[0].models.includes(planner),
      );
      const creds = new Credentials(
        join(dirname(history), "providers", "settings.sqlite"),
        credential,
      );
      for (const [i, p] of all.entries())
        creds.create(creds.prepare(p), keys[i]);
      reviewed = draft;
      return {
        main: remoteRef(all[0].id, planner),
        executor: remoteRef(all[0].id, model1),
        secondExecutor: remoteRef(all[1].id, model2),
      };
    },
    async register(providers: Providers) {
      assert(!resume);
      for (const [i, baseUrl] of bases.entries()) {
        const result = await providers.command(
          {
            type: "provider.manage",
            action: "save",
            name: `api${i + 1}`,
            baseUrl,
            key: keys[i],
          },
          () => false,
        );
        if (!result.ok) {
          console.log(
            "catalog rejected",
            i + 1,
            "error" in result ? result.error.code : "unavailable",
          );
          throw Error();
        }
      }
      const [a, b] = providers.settings().providers;
      assert(
        a.models.includes(planner) &&
          a.models.includes(model1) &&
          b.models.includes(model2),
      );
      return {
        main: remoteRef(a.id, planner),
        executor: remoteRef(a.id, model1),
        secondExecutor: remoteRef(b.id, model2),
      };
    },
  };
}
