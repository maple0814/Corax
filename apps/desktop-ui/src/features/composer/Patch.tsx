import { useMemo, useState, useRef } from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import type { FileChange } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { parsePatch, pairLines, type DiffLine } from "./review-lines.js";
function highlight(text: string) {
  if (text.length > 2048) return text;
  return text
    .split(
      /(\/\/.*|"[^"\n]*"|'[^'\n]*'|\b(?:import|export|const|let|var|function|return|if|else|class|def|async|await|type|interface|fn|pub|from|true|false|null|\d+)\b)/g,
    )
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
}
export function Patch({
  file,
  t,
  add,
  launch,
}: Localized & {
  launch?: (line: number) => void;
  file: FileChange;
  add: (text: string) => void;
}) {
  const [split, set] = useState(false),
    [line, locate] = useState(""),
    [missing, miss] = useState(false);
  const [range, select] = useState<[number, number]>();
  const view = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => parsePatch(file.patch), [file.patch]);
  const selected = range
    ? lines.slice(Math.min(...range), Math.max(...range) + 1)
    : [];
  function cell(row?: DiffLine, side?: "old" | "next") {
    if (!row) return <span />;
    const { old, next, text, index, kind } = row;
    const number = side ? row[side] : [old ?? "·", next ?? "·"].join(" ");
    return (
      <Button
        className={kind}
        data-old={side !== "next" ? old : undefined}
        data-new={side !== "old" ? next : undefined}
        aria-pressed={
          !!range && index >= Math.min(...range) && index <= Math.max(...range)
        }
        title={t("reviewRange")}
        onClick={(e) =>
          select(
            range && (e.shiftKey || range[0] === range[1])
              ? [range[0], index]
              : [index, index],
          )
        }
      >
        <span>{number}</span>
        <code>{highlight(text)}</code>
      </Button>
    );
  }
  return (
    <section>
      <strong>{file.path}</strong>
      <div className="review-actions">
        {launch && (
          <Button
            onClick={() =>
              launch(selected.find((r) => r.next)?.next ?? (Number(line) || 1))
            }
          >
            {t("studioOpen")}
          </Button>
        )}
        <Button onClick={() => add("")}>{t("reviewQuotePath")}</Button>
        {!!file.patch && !file.binary && (
          <>
            <Button onClick={() => set(!split)}>
              {t(split ? "deskUnified" : "deskSplit")}
            </Button>
            <Button onClick={() => add(file.patch)}>
              {t("deskQuotePatch")}
            </Button>
            <Input
              aria-label={t("deskLocate")}
              placeholder={t("deskLocate")}
              inputMode="numeric"
              value={line}
              onChange={(e) => {
                locate(e.target.value);
                miss(false);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                const el = /^[1-9][0-9]{0,7}$/.test(line)
                  ? (view.current?.querySelector<HTMLElement>(
                      `[data-new="${line}"]`,
                    ) ??
                    view.current?.querySelector<HTMLElement>(
                      `[data-old="${line}"]`,
                    ))
                  : null;
                miss(!el);
                el?.focus();
              }}
            />
            {missing && <small role="status">{t("reviewMissingLine")}</small>}
            <small>{t("reviewRange")}</small>
            {!!selected.length && (
              <>
                <Button
                  onClick={() =>
                    add(
                      selected
                        .map(
                          (r) =>
                            `${r.old ?? "-"} → ${r.next ?? "-"}: ${r.text}`,
                        )
                        .join("\n"),
                    )
                  }
                >
                  {t("reviewAttach")} ({selected.length})
                </Button>
                <Button onClick={() => select(undefined)}>
                  {t("reviewClear")}
                </Button>
              </>
            )}
          </>
        )}
      </div>
      {!file.patch || file.binary ? (
        <p>{t(file.binary ? "deskBinary" : "deskNoPatch")}</p>
      ) : (
        <div className="patch-view" ref={view}>
          {split
            ? pairLines(lines).map(({ left, right }, i) => (
                <div className="review-pair" key={i}>
                  {cell(left, "old")}
                  {cell(right, "next")}
                </div>
              ))
            : lines.map((row) => <div key={row.index}>{cell(row)}</div>)}
        </div>
      )}
    </section>
  );
}
