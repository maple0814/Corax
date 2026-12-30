import {
  orchestrationInput,
  isNativeSlashCommand,
  remoteRef,
  routePrompt,
  unsupportedNativeCommand,
  type AgentPolicy,
  type ProviderSettings,
} from "@corax/protocol";

// The displayed model and the pre-handoff guard must use the same catalog.
export function composerAgent(
  text: string,
  main: string | undefined,
  nativePlan: boolean,
  providers?: ProviderSettings,
  policy?: AgentPolicy,
  compactReady = false,
  claude = false,
) {
  const route = routePrompt(text);
  const input = orchestrationInput(text, policy);
  const invalid = input.target === "invalid" || route === "invalid";
  const candidate =
    route === "orchestrate" && input.target !== "codex"
      ? providers?.exec || undefined
      : undefined;
  const textOnly = !!main && main !== "codex";
  const plan = claude || (!textOnly && nativePlan);
  const unsupported =
    unsupportedNativeCommand(
      route,
      plan,
      !textOnly && compactReady && text.trim() === "/compact",
    ) ||
    (textOnly && !(claude && route === "plan") && isNativeSlashCommand(text));
  const missing =
    textOnly &&
    !providers?.providers.some((p) =>
      p.models.some((model) => remoteRef(p.id, model) === main),
    );
  const local = ["agents", "status", "stop", "summary", "workflow"].includes(
    route,
  );
  return {
    route,
    ordinaryNative:
      (!textOnly || claude) &&
      main !== "" &&
      route === "native" &&
      input.intent === "native" &&
      !/^\s*\/skill(?:\s|$)/.test(text),
    textOnly,
    plan,
    unsupported,
    missing,
    input,
    invalid,
    candidate,
    blocked:
      (main === "" && !local) ||
      invalid ||
      input.intent === "unknown" ||
      unsupported ||
      (missing && !local) ||
      (input.enabled && !providers) ||
      (input.target === "executor" && !candidate),
  };
}

export function canSubmitAgent(
  state: ReturnType<typeof composerAgent>,
  executor?: string,
  secondExecutor?: string,
  providers?: ProviderSettings,
) {
  const available = (ref: string) =>
    providers?.providers.some((p) =>
      p.models.some((m) => remoteRef(p.id, m) === ref),
    );
  if (executor?.startsWith("remote:") && !available(executor)) return false;
  if (
    secondExecutor !== undefined &&
    (!executor?.startsWith("remote:") ||
      secondExecutor === executor ||
      !available(secondExecutor))
  )
    return false;
  return (
    state.route !== "stop" &&
    !state.blocked &&
    (executor !== undefined
      ? executor === state.candidate
      : state.input.target !== "executor")
  );
}
