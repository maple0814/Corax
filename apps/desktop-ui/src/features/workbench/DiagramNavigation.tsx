import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { Localized } from "../../app/workbench.js";
import { composingKey } from "../preferences/keyboard.js";
import type { useDiagramSelection } from "./use-diagram-selection.js";

function plain(e: KeyboardEvent) {
  return (
    !e.defaultPrevented &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    !composingKey(e.nativeEvent)
  );
}

export function panDiagram(e: KeyboardEvent<HTMLDivElement>) {
  if (e.target !== e.currentTarget || !plain(e)) return;
  const dx = e.key === "ArrowLeft" ? -48 : e.key === "ArrowRight" ? 48 : 0;
  const dy = e.key === "ArrowUp" ? -48 : e.key === "ArrowDown" ? 48 : 0;
  if (!dx && !dy) return;
  e.preventDefault();
  e.currentTarget.scrollBy({ left: dx, top: dy });
}

type Props = Localized & {
  selection: ReturnType<typeof useDiagramSelection>;
  choose: (index: number) => void;
};
export function DiagramNavigation({
  selection: { query, search, matches, node },
  choose,
  t,
}: Props) {
  const list = useRef<HTMLDivElement>(null),
    hint = useId(),
    results = useId();
  const [focused, setFocused] = useState<number>();
  const tabStop =
    focused !== undefined && matches.some((m) => m.i === focused)
      ? focused
      : (node ?? matches[0]?.i);
  // Scrolling a result into view must not scroll the entire drawer away from the graph.
  useLayoutEffect(() => {
    const box = list.current;
    const selected = box?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (!box || !selected) return;
    const a = selected.getBoundingClientRect(),
      b = box.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom)
      box.scrollTop += a.top - b.top + (a.height - b.height) / 2;
  }, [node, query]);
  function navigate(e: KeyboardEvent, position?: number) {
    if (!matches.length || !plain(e)) return;
    const last = matches.length - 1;
    let next: number;
    if (e.key === "ArrowDown")
      next = position === undefined ? 0 : Math.min(last, position + 1);
    else if (e.key === "ArrowUp")
      next = position === undefined ? last : Math.max(0, position - 1);
    else if (position === undefined) return;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!e.repeat) choose(matches[position].i);
      return;
    } else return;
    e.preventDefault();
    list.current?.querySelectorAll("button")[next]?.focus();
  }
  return (
    <>
      <div className="diagram-search">
        <Input
          type="search"
          aria-label={t("diagramFind")}
          placeholder={t("diagramFind")}
          aria-controls={results}
          aria-describedby={hint}
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => navigate(e)}
        />
        <small id={hint}>{t("diagramNavigate")}</small>
      </div>
      <div
        ref={list}
        id={results}
        className="diagram-list"
        role="group"
        aria-label={t("diagramText")}
        aria-describedby={hint}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setFocused(undefined);
        }}
      >
        {matches.map(({ i, text }, position) => (
          <Button
            type="button"
            key={i}
            tabIndex={i === tabStop ? 0 : -1}
            aria-pressed={i === node}
            onFocus={() => setFocused(i)}
            onKeyDown={(e) => navigate(e, position)}
            onClick={() => choose(i)}
          >
            {text}
          </Button>
        ))}
        {!matches.length && <p role="status">{t("diagramNoMatch")}</p>}
      </div>
    </>
  );
}
