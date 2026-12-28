import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_PLAN_INPUT_BYTES,
  MAX_PLAN_INPUT_FILE_BYTES,
  MAX_PLAN_INPUT_FILES,
} from "@corax/protocol";
import { validateDispatchInputs } from "../src/orchestration/input-boundary.js";

const input = (path: string, text: string) => ({ path, text });

test("runtime dispatch input validation uses content bytes, not JSON metadata", () => {
  const text = "x".repeat(MAX_PLAN_INPUT_BYTES / MAX_PLAN_INPUT_FILES);
  const inputs = Array.from({ length: MAX_PLAN_INPUT_FILES }, (_, i) =>
    input(`file-${i}-${"long-name-".repeat(8)}.txt`, text),
  );
  assert.doesNotThrow(() => validateDispatchInputs(inputs));
  assert.throws(
    () =>
      validateDispatchInputs([
        ...inputs.slice(0, -1),
        input("overflow.txt", text + "x"),
      ]),
    /input_limit/,
  );
});

test("runtime dispatch input validation rejects a file over the per-file limit", () => {
  assert.throws(
    () =>
      validateDispatchInputs([
        input("large.txt", "x".repeat(MAX_PLAN_INPUT_FILE_BYTES + 1)),
      ]),
    /input_limit/,
  );
  assert.throws(
    () =>
      validateDispatchInputs(
        Array.from({ length: MAX_PLAN_INPUT_FILES + 1 }, (_, i) =>
          input(`${i}.txt`, "x"),
        ),
      ),
    /input_limit/,
  );
});
