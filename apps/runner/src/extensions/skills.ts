import { record, shortText } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
export const uri = "corax://review/checklist";
export const checklist =
  "Review the supplied material. Prioritize correctness and missing regression tests. Cite specific evidence, state what could not be verified, and propose focused changes. Do not change files.";
export type SkillSource = {
  scope: "builtin" | "project";
  origin: string;
  content: unknown;
};
export function resolveSkill(name: string, entries: SkillSource[]) {
  const priority = { project: 2, builtin: 1 };
  const seen = new Set<string>();
  let selected;
  for (const x of [...entries].sort(
    (a, b) =>
      priority[b.scope] - priority[a.scope] || a.origin.localeCompare(b.origin),
  )) {
    const v = x.content;
    if (
      !record(v) ||
      !shortText(v.name, 48) ||
      !/^[a-z][a-z0-9-]*$/.test(v.name) ||
      !shortText(v.body, 4096) ||
      redactSensitiveText(v.body) !== v.body ||
      Object.keys(v).length !== 2
    )
      throw new Error("skill_invalid");
    if (v.name !== name) continue;
    if (seen.has(x.scope)) throw new Error("skill_conflict");
    seen.add(x.scope);
    selected ??= { name, body: v.body, scope: x.scope, provenance: x.origin };
  }
  if (!selected) throw new Error("skill_missing");
  return selected;
}
