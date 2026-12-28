import {
  diffLimits,
  isSourceDiff,
  type SourceChange,
  type SourceDiff,
  type SourceDiffRequest,
} from "@corax/protocol";
import { checksum } from "../workspace/approved-files.js";

function lines(text: string) {
  const rows =
    text
      .match(/[^\r\n\u2028\u2029]*(?:\r\n|[\r\n\u2028\u2029]|$)/gu)
      ?.filter(Boolean) ?? [];
  if (rows.length > diffLimits.lines) throw new Error("diff_limit");
  return rows;
}
function change(
  kind: SourceChange["kind"],
  line: number,
  raw: string,
): SourceChange {
  const ending = (["\r\n", "\r", "\n", "\u2028", "\u2029", ""] as const).find(
    (e) => raw.endsWith(e),
  )!;
  return { kind, line, text: raw.slice(0, raw.length - ending.length), ending };
}

// Match complete lines (including their terminators). The suffix table is
// bounded to 1025² 16-bit cells. Prefer removals on ties for a stable patch.
export function sourceDiff(
  { id, previous, node }: SourceDiffRequest,
  oldText: string,
  newText: string,
): SourceDiff {
  const a = lines(oldText),
    b = lines(newText);
  const changes: SourceChange[] = [];
  if (oldText !== newText) {
    const lengths = Array.from(
      { length: a.length + 1 },
      () => new Uint16Array(b.length + 1),
    );
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--)
        lengths[i][j] =
          a[i] === b[j]
            ? lengths[i + 1][j + 1] + 1
            : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
    let i = 0,
      j = 0;
    while (i < a.length || j < b.length) {
      if (a[i] === b[j]) {
        i++;
        j++;
        continue;
      }
      if (changes.length >= diffLimits.changes) throw new Error("diff_limit");
      if (
        j === b.length ||
        (i < a.length && lengths[i + 1][j] >= lengths[i][j + 1])
      ) {
        changes.push(change("remove", i + 1, a[i]));
        i++;
      } else {
        changes.push(change("add", j + 1, b[j]));
        j++;
      }
    }
  }
  const result = {
    id,
    previous,
    node,
    before: checksum(oldText),
    after: checksum(newText),
    changes,
  };
  if (!isSourceDiff(result)) throw new Error("diff_limit");
  return result;
}
