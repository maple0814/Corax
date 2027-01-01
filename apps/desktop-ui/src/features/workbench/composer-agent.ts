import {
  projectChatOnly,
  isIsolatedChat,
  orchestrationInput,
  isNativeSlashCommand,
  hasTarget,
  canChooseChatPermission,
  modelConnection,
  relayProfile,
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
  project = true,
) {
  const route = routePrompt(text);
  const input = orchestrationInput(text, policy);
  const invalid = input.target === "invalid" || route === "invalid";
  const candidate =
    route === "orchestrate" &&
    input.target !== "codex" &&
    !projectChatOnly(providers?.exec)
      ? providers?.exec || undefined
      : undefined;
  const textOnly = !!main && main !== "codex";
  const connection = modelConnection(providers, main);
  const profile = relayProfile(connection?.routing, main);
  const relay = canChooseChatPermission(profile);
  const restricted = projectChatOnly(main);
  const ready = relay || isIsolatedChat(profile);
  const remotePlan = relay && profile.capabilities.includes("plan");
  const plan = remotePlan || (!textOnly && nativePlan);
  const local = ["agents", "status", "stop", "summary", "workflow"].includes(
    route,
  );
  const unsupported =
    (restricted &&
      !local &&
      (!project ||
        !ready ||
        input.intent !== "native" ||
        route !== "native" ||
        text.trimStart().startsWith("/"))) ||
    unsupportedNativeCommand(
      route,
      plan,
      !textOnly && compactReady && text.trim() === "/compact",
    ) ||
    (textOnly &&
      !(remotePlan && route === "plan") &&
      isNativeSlashCommand(text));
  const missing = textOnly && !connection;

  return {
    route,
    restricted,
    ordinaryNative:
      (!textOnly || ready) &&
      main !== "" &&
      route === "native" &&
      input.intent === "native" &&
      !/^\s*\/skill(?:\s|$)/.test(text),
    textOnly,
    plan,
    remotePlan,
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
    !projectChatOnly(ref) &&
    providers?.providers.some((p) => hasTarget(p, ref));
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
