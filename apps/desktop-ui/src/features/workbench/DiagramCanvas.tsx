import { Modal } from "../../components/ui/Modal.js";
import { Button } from "@base-ui/react/button";
import { RangeControl } from "../../components/ui/RangeControl.js";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  diagramLayout,
  type DiagramView,
  type Implementation,
} from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import { DiagramNavigation, panDiagram } from "./DiagramNavigation.js";
import {
  diagramLabel,
  type useDiagramSelection,
} from "./use-diagram-selection.js";

type Props = Localized & {
  report: Implementation;
  view: DiagramView;
  selection: ReturnType<typeof useDiagramSelection>;
};
export function DiagramCanvas({ report, view, selection, t }: Props) {
  const { node, select } = selection;
  const [zoom, resize] = useState(90);
  const [large, expand] = useState(false);
  const pane = useRef<HTMLDivElement>(null),
    toggle = useRef<HTMLButtonElement>(null),
    restoreFocus = useRef(false),
    marker = useId();
  useLayoutEffect(() => {
    if (large) {
      restoreFocus.current = true;
      return;
    }
    if (restoreFocus.current) {
      toggle.current?.focus();
      restoreFocus.current = false;
    }
  }, [large]);
  const { actions } = report;
  const { width, height, nodes, links, lanes } = useMemo(
    () => diagramLayout(actions, view),
    [actions, view],
  );
  const label = (i: number) => diagramLabel(report, i, t);
  const anchor =
    node === undefined
      ? undefined
      : view === "flow"
        ? nodes[node]
        : links[node];
  const center = (
    p: HTMLDivElement | null,
    b: { x: number; y: number } | undefined,
    scale: number,
  ) => {
    if (p && b)
      p.scrollTo({
        left: (b.x * scale) / 100 - p.clientWidth / 2,
        top: (b.y * scale) / 100 - p.clientHeight / 2,
      });
  };
  useLayoutEffect(() => {
    center(pane.current, anchor, zoom);
    const frame = requestAnimationFrame(() =>
      center(pane.current, anchor, zoom),
    );
    return () => cancelAnimationFrame(frame);
  }, [anchor, zoom, large]);
  const choose = (i: number) => {
    if (i === node) center(pane.current, anchor, zoom);
    select(i);
  };
  const content = (
    <>
      <div className="attempt-actions">
        <Button
          ref={toggle}
          type="button"
          autoFocus={large}
          onClick={() => expand(!large)}
        >
          {t(large ? "close" : "diagramExpand")}
        </Button>
        <label>
          {t("diagramZoom")}{" "}
          <RangeControl
            min={40}
            max={200}
            step={10}
            value={zoom}
            onChange={resize}
            label={t("diagramZoom")}
            unit="%"
          />
          {zoom}%
        </label>
      </div>
      <div
        ref={pane}
        className="diagram-scroll"
        onKeyDown={panDiagram}
        aria-description={t("diagramPan")}
        role="region"
        tabIndex={0}
        aria-label={t(view === "sequence" ? "diagramSequence" : "diagramFlow")}
      >
        <svg
          width={(width * zoom) / 100}
          height={(height * zoom) / 100}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
        >
          <defs>
            <marker
              id={marker}
              orient="auto"
              markerWidth="7"
              markerHeight="8"
              refX="7"
              refY="4"
            >
              <path d="M0 0 L7 4 0 8Z" fill="currentColor" />
            </marker>
          </defs>
          {lanes.map(({ x, name, file, disambiguate }, i) => (
            <g key={i}>
              <text x={x} y={24}>
                {file === undefined
                  ? t("diagramCaller")
                  : disambiguate
                    ? t("diagramLaneFile")
                        .replace("{file}", String(file + 1))
                        .replace("{name}", () => name.slice(0, 16))
                    : name.slice(0, 22)}
              </text>
              <path
                d={`M${x} 32V${height}`}
                stroke="currentColor"
                opacity={0.35}
                strokeDasharray="3 4"
              />
            </g>
          ))}
          {links.map((l, i) => (
            <g
              key={i}
              onClick={() => select(l.start)}
              className={node === l.start ? "selected" : ""}
            >
              <path
                d={l.path}
                fill="none"
                stroke="currentColor"
                strokeDasharray={l.dashed ? "5 3" : undefined}
                markerEnd={`url(#${marker})`}
              />
              <text x={l.x} y={l.y}>
                {view === "sequence"
                  ? label(l.start).slice(0, 26)
                  : t(`diagram_${l.label}`)}
              </text>
            </g>
          ))}
          {view === "flow" &&
            nodes.map(({ x, y }, i) => (
              <g
                key={i}
                className={node === i ? "selected" : ""}
                onClick={() => select(i)}
              >
                <rect
                  x={x - 104}
                  y={y - 17}
                  width={208}
                  height={34}
                  rx={actions[i].kind === "condition" ? 17 : 5}
                  fill="var(--color-surface)"
                  stroke="currentColor"
                />
                <text x={x} y={y + 4}>
                  {label(i).slice(0, 26)}
                </text>
              </g>
            ))}
        </svg>
      </div>
      <DiagramNavigation t={t} selection={selection} choose={choose} />
    </>
  );
  return large ? (
    <Modal
      open
      initialFocus={toggle}
      finalFocus={false}
      className="diagram-canvas diagram-large"
      label={t(view === "sequence" ? "diagramSequence" : "diagramFlow")}
      onDismiss={() => expand(false)}
    >
      {content}
    </Modal>
  ) : (
    <div className="diagram-canvas">{content}</div>
  );
}
