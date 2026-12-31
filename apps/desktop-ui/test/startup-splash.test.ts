import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceInk,
  advanceSplash,
  displayPhase,
} from "../src/features/startup/splash.js";
import {
  fadeStart,
  lettering,
  underline,
} from "../src/features/startup/signature.js";

test("a stalled WebView resumes writing before the underline and fade", () => {
  const elapsed = advanceInk(0, 2500);
  assert.ok(elapsed > 0 && elapsed < lettering[0].end);
  assert.ok(lettering.every((stroke) => stroke.end < underline.start));
  assert.ok(underline.end < fadeStart);
  assert.equal(advanceInk(fadeStart - 1, 16), fadeStart);
});

test("the fade needs both the finished signature and a painted desktop", () => {
  assert.equal(displayPhase("writing", true), "writing");
  const complete = advanceSplash("writing", "written");
  assert.equal(displayPhase(complete, false), "holding");
  assert.equal(displayPhase(complete, true), "dismissing");
});

test("skip, drawing failure and timeout win over a final frame", () => {
  for (const phase of ["writing", "holding"] as const) {
    const done = advanceSplash(phase, "finish");
    assert.equal(advanceSplash(done, "written"), "finished");
    assert.equal(displayPhase(done, true), "finished");
  }
});
