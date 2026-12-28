import { Button } from "@base-ui/react/button";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { translate } from "../../i18n/index.js";
import { PreferencesContext } from "../preferences/runtime.js";
import { composingKey } from "../preferences/keyboard.js";
import { createPainter } from "./paint.js";
import { duration, fadeStart } from "./signature.js";
import "./startup.css";

const motionQuery = "(prefers-reduced-motion: reduce)";

function play(canvas: HTMLCanvasElement, finish: () => void) {
  const start = performance.now();
  let frame = 0;
  // Hidden WebViews can suspend animation frames indefinitely.
  const timeout = window.setTimeout(finish, duration + 100);
  const draw = () => {
    const ctx = canvas.getContext("2d");
    const layer = canvas.parentElement;
    if (!ctx || !layer) return finish();
    const paint = createPainter(ctx);
    const tick = (now: number) => {
      const elapsed = Math.max(0, now - start);
      if (elapsed >= duration) return finish();
      if (elapsed > fadeStart)
        layer.style.opacity = String(
          (duration - elapsed) / (duration - fadeStart),
        );
      try {
        paint(elapsed);
      } catch {
        return finish();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };
  try {
    draw();
  } catch {
    // A missing graphics API should never block access to the workbench.
    finish();
  }
  return () => {
    window.clearTimeout(timeout);
    cancelAnimationFrame(frame);
  };
}

export function StartupSplash() {
  const { general, appearance } = useContext(PreferencesContext);
  const [isVisible, setVisible] = useState(
    () => !appearance.reduceMotion && !window.matchMedia(motionQuery).matches,
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!isVisible || !canvas.current) return;
    const motion = window.matchMedia(motionQuery);
    const finish = () => setVisible(false);
    if (appearance.reduceMotion || motion.matches) return finish();
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || composingKey(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish();
      } else if (event.key === "Tab" || event.ctrlKey || event.metaKey)
        finish();
    };
    const stop = play(canvas.current, finish);
    window.addEventListener("keydown", onKey, true);
    motion.addEventListener("change", finish);
    return () => {
      stop();
      window.removeEventListener("keydown", onKey, true);
      motion.removeEventListener("change", finish);
    };
  }, [isVisible, appearance.reduceMotion]);
  if (!isVisible) return null;
  return (
    <Button
      type="button"
      className="startup-splash"
      aria-label={translate(general.language, "skipStartupSplash")}
      onClick={() => setVisible(false)}
    >
      <canvas ref={canvas} width={1344} height={700} aria-hidden="true" />
    </Button>
  );
}
