import { createPainter } from "./paint.js";
import { fadeStart } from "./signature.js";
import { advanceInk } from "./splash.js";

export function playSignature(
  canvas: HTMLCanvasElement,
  dispatch: (event: "written" | "finish") => void,
) {
  let frame = 0;
  let elapsed = 0;
  let previous: number | undefined;
  try {
    const context = canvas.getContext("2d");
    if (!context) return dispatch("finish");
    const paint = createPainter(context);
    const draw = (now: number) => {
      elapsed = advanceInk(elapsed, now - (previous ?? now));
      previous = now;
      try {
        paint(elapsed);
      } catch {
        return dispatch("finish");
      }
      if (elapsed >= fadeStart) return dispatch("written");
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  } catch {
    return dispatch("finish");
  }
  return () => cancelAnimationFrame(frame);
}
