import { useLayoutEffect, useRef, useState } from "react";
import { useDesk } from "../desk/use-desk.js";

export type Anchor = {
  index: number;
  id: string;
  offset: number;
  width: number;
  height: number;
  extent: number;
  scrollTop: number;
};

function dimensions(viewport: HTMLElement) {
  return {
    width: viewport.clientWidth,
    height: viewport.clientHeight,
    extent: viewport.scrollHeight,
    scrollTop: viewport.scrollTop,
  };
}

function rows(viewport: HTMLElement) {
  return viewport.querySelectorAll<HTMLElement>(
    ".message-column [data-message-id]",
  );
}

// The transcript uses column-reverse. A constant scrollTop measures from the
// newest reply, so preserve the first visible message instead while reading.
function capture(viewport: HTMLElement): Anchor | undefined {
  const list = rows(viewport);
  if (!list) return;
  const top = viewport.getBoundingClientRect().top;
  let lo = 0,
    hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list.item(mid)!.getBoundingClientRect().bottom <= top) lo = mid + 1;
    else hi = mid;
  }
  const row = list.item(lo);
  const id = row?.getAttribute("data-message-id");
  if (id)
    return {
      index: lo,
      id,
      offset: row.getBoundingClientRect().top - top,
      ...dimensions(viewport),
    };
}

function restore(viewport: HTMLElement, anchor: Anchor) {
  const list = rows(viewport);
  if (!list) return;
  if (list.item(anchor.index)?.getAttribute("data-message-id") !== anchor.id)
    anchor.index = Array.from(list).findIndex(
      (row) => row.getAttribute("data-message-id") === anchor.id,
    );
  const row = list.item(anchor.index);
  if (!row) return;
  const rect = row.getBoundingClientRect();
  const offset = Math.max(anchor.offset, 1 - rect.height);
  const delta = rect.top - viewport.getBoundingClientRect().top - offset;
  if (Math.abs(delta) > 0.5) viewport.scrollTop += delta;
  Object.assign(anchor, dimensions(viewport));
}

export function useTranscriptScroll(filter: string, anchorRevision = 0) {
  const desk = useDesk();
  const save = desk?.rememberAnchor;
  const viewport = useRef<HTMLDivElement>(null);
  const reading = useRef<Anchor | undefined>(
    desk?.state.anchor && { ...desk.state.anchor },
  );
  useLayoutEffect(() => () => save?.(reading.current), [save]);
  const [pinned, setPinned] = useState(true);
  function preserveAnchor() {
    if (viewport.current && !filter)
      reading.current = capture(viewport.current);
  }
  const onScroll = () => {
    const node = viewport.current;
    if (!node) return;
    const prior = reading.current;
    // WebKit can emit scroll for the new layout before its ResizeObserver.
    // That scroll describes reflow, not the reader choosing another message.
    if (
      !filter &&
      prior &&
      (node.clientWidth !== prior.width ||
        node.clientHeight !== prior.height ||
        node.scrollHeight !== prior.extent)
    ) {
      restore(node, prior);
    }
    const latest = node.scrollTop >= -2;
    // A correction may be rounded to a device pixel. Don't accumulate that
    // rounding by treating the resulting scroll event as a new bookmark.
    if (!filter && (latest || node.scrollTop !== prior?.scrollTop))
      reading.current = latest ? undefined : capture(node);
    setPinned(latest);
  };
  function jump() {
    if (!filter) reading.current = undefined;
    if (viewport.current) viewport.current.scrollTop = 0;
    onScroll();
  }
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    if (filter || !reading.current) node.scrollTop = 0;
    else restore(node, reading.current);
    setPinned(node.scrollTop >= -2);
    if (filter) return;
    const observer = new ResizeObserver(() => {
      if (reading.current) restore(node, reading.current);
    });
    observer.observe(node);
    if (node.firstElementChild) observer.observe(node.firstElementChild);
    return () => observer.disconnect();
  }, [filter, anchorRevision]);
  return { viewport, pinned, jump, onScroll, preserveAnchor };
}
