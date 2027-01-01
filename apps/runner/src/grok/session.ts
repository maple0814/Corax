import { basename, join } from "node:path";
import { record, scopedPath } from "@corax/protocol";
import type { PermissionRequest } from "../acp/client.js";
import type { ProjectInput } from "../acp/project-session.js";
import { acpPermission } from "../acp/permission.js";
import type { ApprovedFiles } from "../workspace/approved-files.js";
export function grokPermission(
  input: ProjectInput,
  files: ApprovedFiles,
  token: string,
): PermissionRequest {
  return async (params) => {
    const { binding, turn } = input;
    const call = params.toolCall;
    if (!record(call) || call.kind !== "edit" || !record(call.rawInput))
      return { outcome: "cancelled" };
    const raw = call.rawInput;
    if (
      raw.variant !== "Write" ||
      typeof raw.content !== "string" ||
      typeof raw.file_path !== "string" ||
      Object.keys(raw).length !== 3
    )
      return { outcome: "cancelled" };
    const file = basename(raw.file_path);
    if (
      !scopedPath(file) ||
      (raw.file_path !== file && raw.file_path !== join(files.root, file))
    )
      return { outcome: "cancelled" };
    const { allow, deny, summary } = acpPermission(params, token);
    if (
      allow !== "allow-once" ||
      deny !== "reject-once" ||
      summary.includes(binding.key)
    )
      return { outcome: "cancelled" };
    binding.check();
    files.requireVacant([file]);
    return new Promise((resolve) =>
      turn.ask("Grok Build", summary, (decision) => {
        try {
          binding.check();
          files.requireVacant([file]);
          resolve({
            outcome: "selected",
            optionId: decision === "accept" ? allow : deny,
          });
        } catch {
          resolve({ outcome: "cancelled" });
        }
      }),
    );
  };
}
