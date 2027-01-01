import { workspacePathKey } from "../workspace/path-key.js";
import { createHash } from "node:crypto";

export function rebuildDigest(
  workspace: string,
  sessionId: string,
  generation: number,
  instanceId: string,
  throughSeq: number,
  summary: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        workspacePathKey(workspace),
        sessionId,
        generation,
        instanceId,
        throughSeq,
        summary,
      ]),
    )
    .digest("hex");
}
