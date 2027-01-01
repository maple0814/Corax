import type { PlanRevision } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
export function WorktreeBaseline({
  t,
  revision,
}: Localized & { revision: PlanRevision }) {
  const tree = revision.worktree;
  if (!tree) return null;
  return (
    <p>
      {t("planWorktree")} · <bdi>{tree.branch}</bdi> ·{" "}
      <code title={tree.head}>{tree.head.slice(0, 12)}</code>
      <br />
      <bdi>{revision.workspace}</bdi>
    </p>
  );
}
