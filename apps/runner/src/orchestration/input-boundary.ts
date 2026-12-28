import {
  MAX_PLAN_INPUT_BYTES,
  MAX_PLAN_INPUT_FILE_BYTES,
  MAX_PLAN_INPUT_FILES,
} from "@corax/protocol";

export type DispatchInput = { path: string; text: string };

/**
 * Validate the exact input snapshot that is about to be recorded and sent to
 * an executor. The plan admission check protects the persisted shape; this
 * runtime check protects the bytes actually read from the workspace.
 */
export function validateDispatchInputs(inputs: readonly DispatchInput[]) {
  if (
    inputs.length > MAX_PLAN_INPUT_FILES ||
    inputs.some(
      ({ text }) => Buffer.byteLength(text) > MAX_PLAN_INPUT_FILE_BYTES,
    ) ||
    inputs.reduce((total, { text }) => total + Buffer.byteLength(text), 0) >
      MAX_PLAN_INPUT_BYTES
  )
    throw new Error("input_limit");
}
