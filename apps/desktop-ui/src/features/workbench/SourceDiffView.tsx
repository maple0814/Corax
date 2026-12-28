import type { SourceDiff } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";

const endings = {
  "": "∅",
  "\n": "LF",
  "\r": "CR",
  "\r\n": "CRLF",
  "\u2028": "LS",
  "\u2029": "PS",
};
export function SourceDiffView({
  diff,
  before,
  after,
  t,
}: Localized & { diff: SourceDiff; before: string; after: string }) {
  if (diff.before !== before || diff.after !== after)
    return <p role="alert">{t("source_stale")}</p>;
  return (
    <div className="source-diff">
      <small>{t("diagramDiffScope")}</small>
      <small>
        {before.slice(0, 12)} → {after.slice(0, 12)}
      </small>
      <pre role="status" dir="ltr">
        {diff.changes
          .map(
            ({ kind, line, text, ending }) =>
              `${kind === "add" ? "+" : "−"} ${line} [${endings[ending]}] ${text}`,
          )
          .join("\n") || t("diagramDiffSame")}
      </pre>
    </div>
  );
}
