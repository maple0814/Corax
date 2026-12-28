import { useLayoutEffect, useRef, useState } from "react";
import { composingKey } from "../features/preferences/keyboard.js";
import { paneBounds, type PaneSide, type Text } from "../app/workbench.js";

export type PaneWidth = { width: number; setWidth: (value: number) => void };

type Props = PaneWidth & { side: PaneSide; t: Text };

export function PaneDivider({ side, t, width, setWidth }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; x: number; width: number } | null>(
    null,
  );
  const [available, setAvailable] = useState(window.innerWidth);
  const left = side === "left";
  const { min, max, initial } = paneBounds(side, available);
  const current = Math.min(width, max);
  const direction = left ? 1 : -1;
  const label = t(left ? "resizeSidebar" : "instanceResize");
  const resize = (value: number) =>
    setWidth(Math.max(min, Math.min(max, Math.round(value))));
  useLayoutEffect(() => {
    const container = ref.current?.closest(
      left ? ".corax-shell" : ".corax-main",
    );
    if (!container) return;
    const measure = () => setAvailable(container.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [left]);
  return (
    <div
      ref={ref}
      className={`pane-divider ${left ? "sidebar-resize" : "monitor-resize"}`}
      role="separator"
      tabIndex={max > min ? 0 : -1}
      aria-label={label}
      aria-orientation="vertical"
      aria-controls={left ? "thread-navigation" : "codex-activity-drawer"}
      aria-valuenow={current}
      aria-valuemin={min}
      aria-valuemax={max}
      title={`${label} · ${t("resizeHint")}`}
      onDoubleClick={() => setWidth(initial)}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointer: event.pointerId,
          x: event.clientX,
          width: current,
        };
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (
          start?.pointer === event.pointerId &&
          event.currentTarget.hasPointerCapture(event.pointerId)
        )
          resize(start.width + direction * (event.clientX - start.x));
      }}
      onKeyDown={(event) => {
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          composingKey(event.nativeEvent)
        )
          return;
        switch (event.key) {
          case "Enter":
            setWidth(initial);
            break;
          case "Home":
            resize(min);
            break;
          case "End":
            resize(max);
            break;
          case "ArrowLeft":
            resize(current - direction * 12);
            break;
          case "ArrowRight":
            resize(current + direction * 12);
            break;
          default:
            return;
        }
        event.preventDefault();
      }}
    />
  );
}
