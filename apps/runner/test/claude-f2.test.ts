import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  paymentGuard,
  claudeRoute,
  resultText,
} from "../../../scripts/fixtures/claude-f2-route.js";
test("F2 admits exactly one duplicate guard, never additional code", () => {
  const line = "if (seen(id)) return 'duplicate';";
  assert.equal(paymentGuard('if(seen(id)) return "duplicate"'), line);
  assert.equal(paymentGuard("```js\n" + line + "\n```"), line);
  for (const raw of [
    line + " credit(id);",
    'if (!seen(id)) return "duplicate";',
    line + "\nextra",
    'return "duplicate";',
    'if(seen(id)) return\n"duplicate";',
  ])
    assert.throws(() => paymentGuard(raw), /candidate_mismatch/);
});
test("F2 pins TLS path, single model and terminal CLI success", () => {
  const settings = {
    api2: "https://test.invalid/prefix/v1/",
    key2: randomUUID(),
    model2: "deepseek-test",
  };
  assert.equal(
    claudeRoute(settings).endpoint,
    "https://test.invalid/prefix/v1/messages",
  );
  assert.throws(() => claudeRoute({ ...settings, api2: "http://localhost" }));
  const ok = {
    type: "result",
    subtype: "success",
    is_error: false,
    num_turns: 1,
    permission_denials: [],
    modelUsage: { "deepseek-test": {} },
    result: "ok",
  };
  assert.equal(resultText(ok, settings.model2), "ok");
  for (const patch of [
    { modelUsage: { other: {} } },
    { num_turns: 2 },
    { permission_denials: [{}] },
    { is_error: true },
  ])
    assert.throws(() => resultText({ ...ok, ...patch }, settings.model2));
});
