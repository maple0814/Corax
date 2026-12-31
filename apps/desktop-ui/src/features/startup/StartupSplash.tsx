import { Button } from "@base-ui/react/button";
import {
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { playSignature } from "./play.js";
import { duration, fadeStart } from "./signature.js";
import { translate } from "../../i18n/index.js";
import { PreferencesContext } from "../preferences/runtime.js";
import { composingKey } from "../preferences/keyboard.js";
import { advanceSplash, displayPhase, timeoutMs } from "./splash.js";
import "./startup.css";

const motionQuery = "(prefers-reduced-motion: reduce)";

// Commit alongside the lazy desktop, then give WebView2 a paint before fading.
function FirstPaint({ onPaint }: { onPaint: (ready: true) => void }) {
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => onPaint(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [onPaint]);
  return null;
}

export function StartupSplash({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  return (
    <>
      <SplashOverlay ready={ready} />
      <Suspense fallback={null}>
        {children}
        <FirstPaint onPaint={setReady} />
      </Suspense>
    </>
  );
}

function SplashOverlay({ ready }: { ready: boolean }) {
  const { general, appearance } = useContext(PreferencesContext);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, dispatch] = useReducer(
    advanceSplash,
    appearance.reduceMotion,
    (reduced) =>
      reduced || window.matchMedia(motionQuery).matches
        ? "finished"
        : "writing",
  );
  const phase = displayPhase(state, ready);
  const isVisible = phase !== "finished";
  useLayoutEffect(() => {
    if (phase === "writing" && canvas.current)
      return playSignature(canvas.current, dispatch);
  }, [phase]);
  useLayoutEffect(() => {
    if (!isVisible) return;
    const motion = window.matchMedia(motionQuery);
    const finish = () => dispatch("finish");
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
    window.addEventListener("keydown", onKey, true);
    motion.addEventListener("change", finish);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      motion.removeEventListener("change", finish);
    };
  }, [isVisible, appearance.reduceMotion]);
  useLayoutEffect(() => {
    if (phase === "finished") return;
    const timeout = window.setTimeout(
      () => dispatch("finish"),
      timeoutMs[phase],
    );
    return () => window.clearTimeout(timeout);
  }, [phase]);
  if (!isVisible) return null;
  return (
    <Button
      type="button"
      className="startup-splash"
      data-phase={phase}
      style={{ animationDuration: duration - fadeStart + "ms" }}
      aria-label={translate(general.language, "skipStartupSplash")}
      onClick={() => dispatch("finish")}
      onAnimationEnd={(event) => {
        if (event.animationName === "startup-dismiss") dispatch("finish");
      }}
    >
      <canvas ref={canvas} width={1344} height={700} aria-hidden="true" />
    </Button>
  );
}
