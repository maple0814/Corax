import {
  executionChoice,
  isNativeSlashCommand,
  nativePlanTask,
  routePrompt,
  type CoraxCommand,
} from "@corax/protocol";
import type { CodexAppServerPort } from "../codex/app-server.js";
import { codexProfile } from "../codex/profile.js";
import { compactRequest } from "./native-compact.js";

// Only checks that need no session, provider lookup or native RPC belong here.
// Live model, binding, permission and execution checks still run at admission.
export function turnRoute(
  codex: CodexAppServerPort,
  command: Extract<CoraxCommand, { type: "turn.send" }>,
) {
  const route = routePrompt(command.text);
  if (
    route === "plan" &&
    (command.permission?.instanceId.startsWith("claude:") ||
      command.permission?.instanceId.startsWith("gemini:")) &&
    nativePlanTask(command.text)
  )
    return route;
  const localSkill = /^\s*\/skill(?:\s|$)/.test(command.text);
  if (
    command.main &&
    command.main !== "codex" &&
    isNativeSlashCommand(command.text) &&
    !localSkill
  )
    return "capability_unavailable";
  switch (route) {
    case "native":
    case "orchestrate":
      return executionChoice(command.text, command.executor) === "invalid"
        ? "model_not_available"
        : route;
    case "plan":
      if (
        nativePlanTask(command.text) &&
        (!command.main || command.main === "codex") &&
        codexProfile(codex).capabilities.includes("plan")
      )
        return route;
      break;
    case "compact":
      if (compactRequest(command)) return route;
  }
  return "capability_unavailable";
}
