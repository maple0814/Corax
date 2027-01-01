import { record } from "@corax/protocol";
import { ProviderFailure } from "../providers/compatible.js";
import { redactSensitiveText } from "../security/redaction.js";
const invalid = () => new ProviderFailure("capability_unavailable");
export function acpPermission(params: Record<string, unknown>, key: string) {
  const { options, toolCall } = params;
  if (
    typeof params.sessionId !== "string" ||
    !record(toolCall) ||
    typeof toolCall.toolCallId !== "string" ||
    !toolCall.toolCallId ||
    toolCall.toolCallId.length > 256 ||
    typeof toolCall.title !== "string" ||
    !toolCall.title.trim() ||
    !Array.isArray(options) ||
    !options.length ||
    options.length > 32
  )
    throw invalid();
  const ids = new Set<string>();
  let allow: string | undefined;
  let deny: string | undefined;
  for (const option of options) {
    if (
      !record(option) ||
      typeof option.optionId !== "string" ||
      !option.optionId ||
      option.optionId.length > 128 ||
      ids.has(option.optionId)
    )
      throw invalid();
    ids.add(option.optionId);
    if (option.kind === "allow_once") {
      if (allow) throw invalid();
      allow = option.optionId;
    }
    if (option.kind === "reject_once") {
      if (deny) throw invalid();
      deny = option.optionId;
    }
  }
  const details = toolCall.rawInput ?? toolCall.content ?? toolCall.locations;
  const summary =
    details === undefined
      ? toolCall.title
      : toolCall.title + "\n" + JSON.stringify(details);
  if (
    summary.length > 4000 ||
    summary.includes(key) ||
    redactSensitiveText(summary, 4000) !== summary ||
    /\p{Cf}/u.test(summary)
  )
    throw invalid();
  return { allow, deny, summary };
}
